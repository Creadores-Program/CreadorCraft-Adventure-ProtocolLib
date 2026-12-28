import { DataPacket } from "../datapackets/DataPacket";
import { PingPacket } from "../datapackets/bidirectional/PingPacket";
import { PacketRegistry } from "./PacketRegistry";
import { ConnectionListener } from "./ConnectionListener";
import { WsConnection } from "./ws/WsConnection";

/** Interfaz mínima del WebSocket nativo (navegadores y Node 22+). */
interface NativeWebSocket{
    binaryType: string;
    send(data: ArrayBuffer | ArrayBufferView | string): void;
    close(code?: number, reason?: string): void;
    onopen: (() => void) | null;
    onclose: (() => void) | null;
    onmessage: ((event: {data: unknown}) => void) | null;
    onerror: (() => void) | null;
}

/**
 * Cliente del protocolo CreadorCraft Adventure sobre WebSocket (el transporte
 * oficial del protocolo; opcionalmente WSS con setTls(true)).
 *
 * Uso doble de la clase:
 * - Crear un cliente: new Client("ip", 6432), luego setConnectionListener(...)
 *   y connect(). Podrá enviar y recibir DataPackets del servidor.
 * - Manejar un cliente desde el servidor: el Server entrega instancias ya
 *   conectadas en su listener (onConnect / onPacketReceive). Esas instancias
 *   no pueden llamar a connect() ni tener listener propio: sirven para
 *   sendPacket() y disconnect().
 *
 * La conexión se cierra automáticamente si pasan READ_TIMEOUT_MS (2 minutos)
 * sin recibir datos. Para evitarlo, ambos extremos envían un PingPacket como
 * heartbeat cada HEARTBEAT_MS (15 segundos), como indica el protocolo.
 */
export class Client{
    /** Timeout de lectura por defecto: 2 minutos sin recibir datos. */
    public static readonly READ_TIMEOUT_MS: number = 120000;
    /** Intervalo del heartbeat (PingDatapacket) por defecto: 15 segundos. */
    public static readonly HEARTBEAT_MS: number = 15000;

    private readonly clientSide: boolean;
    private readonly ip: string;
    private readonly port: number;
    private readonly timeoutMs: number;
    private readonly heartbeatMs: number;
    private readonly conn: WsConnection | null;

    private listener: ConnectionListener | null = null;
    private ws: NativeWebSocket | null = null;
    private connected = false;
    private connectStarted = false;
    private disconnectFired = false;
    private secure = false;
    private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    private idleTimer: ReturnType<typeof setTimeout> | null = null;

    /** Callbacks internos que conecta el Server (uso del lado servidor). */
    public internalPacketHandler: ((packet: DataPacket, client: Client) => void) | null = null;
    public internalCloseHandler: (() => void) | null = null;

    /** Crea un cliente hacia ip:port (igual que Server); luego setConnectionListener y connect(). */
    constructor(ip: string, port: number, timeoutMs?: number, heartbeatMs?: number);
    /** Constructor interno: uso del lado servidor. */
    constructor(conn: WsConnection, timeoutMs: number, heartbeatMs: number);
    constructor(ipOrConn: string | WsConnection, portOrTimeout: number, timeoutOrHeartbeat?: number, heartbeatArg?: number){
        if(ipOrConn instanceof WsConnection){
            this.clientSide = false;
            this.conn = ipOrConn;
            this.ip = ipOrConn.getRemoteAddress();
            this.port = ipOrConn.getRemotePort();
            this.timeoutMs = portOrTimeout;
            this.heartbeatMs = timeoutOrHeartbeat ?? 0;
            this.connected = true;
            ipOrConn.onMessage = (bytes) => this.handleServerBytes(bytes);
            ipOrConn.onClose = () => this.fireServerClosed();
        }else{
            if(typeof ipOrConn !== "string" || ipOrConn.length === 0){
                throw new Error("Ip cannot be null or empty");
            }
            Client.checkPort(portOrTimeout);
            const timeoutMs = timeoutOrHeartbeat ?? Client.READ_TIMEOUT_MS;
            const heartbeatMs = heartbeatArg ?? Client.HEARTBEAT_MS;
            if(timeoutMs <= 0){
                throw new Error(`Timeout must be greater than 0. Received: ${timeoutMs}`);
            }
            if(heartbeatMs < 0){
                throw new Error(`Heartbeat cannot be less than 0. Received: ${heartbeatMs}`);
            }
            this.clientSide = true;
            this.conn = null;
            this.ip = ipOrConn;
            this.port = portOrTimeout;
            this.timeoutMs = timeoutMs;
            this.heartbeatMs = heartbeatMs;
        }
    }

    /** Asigna el listener de conexión, desconexión y recepción de DataPackets del servidor. */
    public setConnectionListener(listener: ConnectionListener): void{
        if(!this.clientSide){
            throw new Error("This Client belongs to a Server connection and cannot have its own listener; use the Server listener instead.");
        }
        this.listener = listener;
    }

    /** Habilita TLS (wss://); llamar antes de connect(). */
    public setTls(secure: boolean): void{
        this.secure = secure;
    }

    /** Conecta al servidor de forma asíncrona: al establecerse la conexión se llama a onConnect. */
    public connect(): void{
        if(!this.clientSide){
            throw new Error("This Client instance belongs to a Server connection and cannot be connected.");
        }
        if(this.connectStarted){
            throw new Error("connect() can only be called once per Client instance.");
        }
        this.connectStarted = true;
        const WebSocketImpl = (globalThis as {WebSocket?: new (url: string) => NativeWebSocket}).WebSocket;
        if(WebSocketImpl === undefined){
            throw new Error("No global WebSocket available: use Node 22+, Deno, Bun or a browser.");
        }
        const ws = new WebSocketImpl(`${this.secure ? "wss" : "ws"}://${this.ip}:${this.port}/`);
        ws.binaryType = "arraybuffer";
        this.ws = ws;
        ws.onopen = () => {
            this.connected = true;
            this.startHeartbeat();
            this.resetIdleTimer();
            this.listener?.onConnect?.(this);
        };
        ws.onmessage = (event) => {
            this.resetIdleTimer();
            this.handleClientBytes(new Uint8Array(event.data as ArrayBuffer));
        };
        ws.onclose = () => this.fireDisconnect();
        ws.onerror = () => {
            // onclose se llama justo después
        };
    }

    /** Cierra la conexión de forma elegante. */
    public disconnect(): void{
        if(this.ws !== null){
            this.ws.close(1000, "disconnect");
        }
        this.conn?.close();
    }

    /** Envía un DataPacket al otro extremo. */
    public sendPacket(packet: DataPacket): void{
        if(!this.isConnected()){
            throw new Error("Client is not connected");
        }
        const bytes = PacketRegistry.encode(packet);
        if(this.ws !== null){
            this.ws.send(bytes);
        }else if(this.conn !== null){
            this.conn.sendBinary(bytes);
        }
    }

    public isConnected(): boolean{
        return this.connected;
    }

    public getIp(): string{
        return this.ip;
    }

    public getPort(): number{
        return this.port;
    }

    public getAddress(): string{
        return `${this.ip}:${this.port}`;
    }

    private handleClientBytes(bytes: Uint8Array): void{
        let packet: DataPacket;
        try{
            packet = PacketRegistry.decode(bytes, false);
        }catch(e){
            this.ws?.close(1002, "unknown packet");
            return;
        }
        this.listener?.onPacketReceive?.(packet, this);
    }

    private handleServerBytes(bytes: Uint8Array): void{
        let packet: DataPacket;
        try{
            packet = PacketRegistry.decode(bytes, true);
        }catch(e){
            this.conn?.close();
            return;
        }
        this.internalPacketHandler?.(packet, this);
    }

    private fireServerClosed(): void{
        if(this.disconnectFired){
            return;
        }
        this.disconnectFired = true;
        this.connected = false;
        this.internalCloseHandler?.();
    }

    private fireDisconnect(): void{
        if(this.disconnectFired){
            return;
        }
        this.disconnectFired = true;
        this.connected = false;
        this.stopTimers();
        this.listener?.onDisconnect?.(this);
    }

    private startHeartbeat(): void{
        if(this.heartbeatMs <= 0){
            return;
        }
        this.heartbeatTimer = setInterval(() => {
            try{
                if(this.isConnected()){
                    this.sendPacket(new PingPacket());
                }
            }catch(e){
                // la conexión ya se cerró
            }
        }, this.heartbeatMs);
    }

    private resetIdleTimer(): void{
        if(this.idleTimer !== null){
            clearTimeout(this.idleTimer);
        }
        this.idleTimer = setTimeout(() => {
            // 2 minutos sin recibir datos del servidor: time-out
            this.ws?.close(1000, "timeout");
        }, this.timeoutMs);
    }

    private stopTimers(): void{
        if(this.heartbeatTimer !== null){
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
        if(this.idleTimer !== null){
            clearTimeout(this.idleTimer);
            this.idleTimer = null;
        }
    }

    private static checkPort(port: number): void{
        if(port < 0 || port > 65535){
            throw new Error(`Port must be between 0 and 65535. Received: ${port}`);
        }
    }
}
