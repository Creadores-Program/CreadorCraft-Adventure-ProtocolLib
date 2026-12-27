import * as http from "http";
import * as https from "https";
import * as crypto from "crypto";
import { Socket } from "net";
import { WsConnection } from "./WsConnection";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** Opciones TLS para servir WSS. */
export interface TlsOptions{
    key: string | Buffer;
    cert: string | Buffer;
}

/**
 * Servidor WebSocket sobre http/https con handshake RFC 6455, sin dependencias
 * externas. Acepta la conexión y entrega una WsConnection por cliente.
 */
export class WsServer{
    private server: http.Server | https.Server | null = null;
    private boundPort: number | null = null;

    /** Se llama con cada conexión WebSocket aceptada. */
    public onConnection: (connection: WsConnection) => void = () => {};

    /**
     * Empieza a escuchar en ip:port. Sin opciones TLS sirve ws://, con ellas wss://.
     *
     * @param listening se llama cuando el puerto quedó en escucha
     */
    public start(ip: string, port: number, tls?: TlsOptions, listening?: () => void): void{
        if(this.server !== null){
            throw new Error("WsServer is already running");
        }
        const requestHandler = (_req: http.IncomingMessage, res: http.ServerResponse) => {
            res.writeHead(426, {"Upgrade": "websocket"});
            res.end();
        };
        this.server = tls !== undefined
            ? https.createServer({key: tls.key, cert: tls.cert}, requestHandler)
            : http.createServer(requestHandler);
        this.server.on("upgrade", (req: http.IncomingMessage, socket: Socket, head: Buffer) => {
            this.handleUpgrade(req, socket, head);
        });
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

    private handleUpgrade(req: http.IncomingMessage, socket: Socket, head: Buffer): void{
        const key = req.headers["sec-websocket-key"];
        const upgrade = (req.headers["upgrade"] ?? "").toString().toLowerCase();
        const version = req.headers["sec-websocket-version"];
        if(upgrade !== "websocket" || typeof key !== "string" || key.length === 0 || version !== "13"){
            socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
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
        this.onConnection(new WsConnection(socket, head));
    }
}
