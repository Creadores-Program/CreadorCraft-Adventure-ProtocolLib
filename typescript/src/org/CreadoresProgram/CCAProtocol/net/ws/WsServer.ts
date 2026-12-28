import * as crypto from "node:crypto";
import * as tls from "node:tls";
import { createServer as netCreateServer, Server as NetServer, Socket } from "node:net";
import { Buffer } from "node:buffer";
import { WsConnection, normalizeIp } from "./WsConnection";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** Opciones TLS para servir WSS. */
export interface TlsOptions{
    key: string | Buffer;
    cert: string | Buffer;
}

/**
 * Servidor WebSocket sobre sockets TCP (node:net / node:tls) con handshake
 * RFC 6455 parseado a mano, sin dependencias externas y sin node:http (cuyo
 * evento "upgrade" no expone la IP remota en Deno). Funciona igual en Node,
 * Deno y Bun. Acepta la conexión y entrega una WsConnection por cliente.
 */
export class WsServer{
    private server: NetServer | tls.Server | null = null;
    private boundPort: number | null = null;

    /** Se llama con cada conexión WebSocket aceptada. */
    public onConnection: (connection: WsConnection) => void = () => {};

    /** Decide si una IP puede conectarse; devolver false la rechaza antes del handshake (bloqueo de IPs). */
    public isAddressAllowed: (ip: string) => boolean = () => true;

    /**
     * Empieza a escuchar en ip:port. Sin opciones TLS sirve ws://, con ellas wss://.
     *
     * @param listening se llama cuando el puerto quedó en escucha
     */
    public start(ip: string, port: number, tlsOpts?: TlsOptions, listening?: () => void): void{
        if(this.server !== null){
            throw new Error("WsServer is already running");
        }
        const connectionHandler = (socket: Socket) => this.handleSocket(socket);
        this.server = tlsOpts !== undefined
            ? tls.createServer({key: tlsOpts.key, cert: tlsOpts.cert}, connectionHandler)
            : netCreateServer(connectionHandler);
        this.server.on("error", () => {});
        this.server.listen(port, ip, () => {
            const address = this.server?.address();
            if(address !== null && typeof address === "object"){
                this.boundPort = address.port;
            }
            listening?.();
        });
    }

    /** Puerto real en escucha (útil si se usó el puerto 0). */
    public getPort(): number | null{
        return this.boundPort;
    }

    public stop(): void{
        if(this.server === null){
            return;
        }
        const server = this.server;
        this.server = null;
        this.boundPort = null;
        server.close();
        (server as unknown as {closeAllConnections?: () => void}).closeAllConnections?.();
    }

    private handleSocket(socket: Socket): void{
        const remoteIp = normalizeIp(socket.remoteAddress);
        if(remoteIp !== null && !this.isAddressAllowed(remoteIp)){
            // IP bloqueada: se rechaza la conexión antes de procesar nada
            socket.destroy();
            return;
        }
        // Acumular hasta el final de las cabeceras HTTP y procesar el handshake
        let buffered: Buffer = Buffer.alloc(0);
        const readHeaders = (chunk: Buffer): void => {
            buffered = buffered.length === 0 ? chunk : Buffer.concat([buffered, chunk]);
            const headerEnd = buffered.indexOf("\r\n\r\n");
            if(headerEnd === -1){
                if(buffered.length > 16384){
                    socket.destroy();
                }
                return;
            }
            socket.removeListener("data", readHeaders);
            const headText = buffered.subarray(0, headerEnd).toString("latin1");
            const rest = buffered.subarray(headerEnd + 4);
            this.handleUpgradeRequest(socket, headText, rest);
        };
        socket.on("data", readHeaders);
        // Un listener de error es obligatorio para que un reset del cliente no tire el proceso
        socket.on("error", () => {});
    }

    private handleUpgradeRequest(socket: Socket, headText: string, rest: Buffer): void{
        const lines = headText.split("\r\n");
        const requestLine = lines[0].split(" ");
        const method = requestLine[0];
        const headers = new Map<string, string>();
        for(let i = 1; i < lines.length; i++){
            const colon = lines[i].indexOf(":");
            if(colon > 0){
                headers.set(lines[i].slice(0, colon).trim().toLowerCase(), lines[i].slice(colon + 1).trim());
            }
        }
        const upgrade = (headers.get("upgrade") ?? "").toLowerCase();
        const connection = (headers.get("connection") ?? "").toLowerCase();
        const key = headers.get("sec-websocket-key");
        const version = headers.get("sec-websocket-version");
        const connectionHasUpgrade = connection.split(",").map(token => token.trim()).includes("upgrade");
        if(upgrade !== "websocket" || method !== "GET" || !connectionHasUpgrade
            || key === undefined || key.length === 0 || version !== "13"){
            // No es un handshake de WebSocket válido
            if(upgrade !== "websocket" && (method === "GET" || method === "POST")){
                socket.write("HTTP/1.1 426 Upgrade Required\r\nUpgrade: websocket\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
            }else{
                socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
            }
            socket.destroy();
            return;
        }
        const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
        socket.write(
            "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            `Sec-WebSocket-Accept: ${accept}\r\n` +
            "\r\n"
        );
        socket.setNoDelay(true);
        this.onConnection(new WsConnection(socket, rest));
    }
}
