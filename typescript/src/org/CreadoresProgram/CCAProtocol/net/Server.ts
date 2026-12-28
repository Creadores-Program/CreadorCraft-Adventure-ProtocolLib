import { ConnectionListener } from "./ConnectionListener";
import { Client } from "./Client";
import { DataPacket } from "../datapackets/DataPacket";
import { PingPacket } from "../datapackets/bidirectional/PingPacket";
import { WsServer, TlsOptions } from "./ws/WsServer";
import { WsConnection } from "./ws/WsConnection";

/**
 * Servidor del protocolo CreadorCraft Adventure sobre WebSocket (el transporte
 * oficial del protocolo; opcionalmente WSS con setTls()).
 *
 * ```ts
 * const server = new Server("0.0.0.0", 3984);
 * server.setConnectionListener({
 *     onConnect(client) { ... },
 *     onDisconnect(client) { ... },
 *     onPacketReceive(packet, client) { ... }
 * });
 * server.start();
 * ```
 *
 * Cada cliente conectado se entrega como un Client (sin forma de llamar a
 * connect()): sirve para sendPacket y disconnect. Las conexiones sin recibir
 * datos durante READ_TIMEOUT_MS (2 minutos) se cierran por time-out; para
 * evitarlo el servidor envía un PingPacket como heartbeat cada
 * HEARTBEAT_MS (15 segundos), como indica el protocolo.
 *
 * Bloqueo de IPs: el servidor puede banAddress(ip) una IP (por ejemplo si
 * detectas un ataque o un abuso desde tu propio listener) y esa IP queda
 * rechazada. La librería solo ofrece el bloqueo; la detección de ataques te
 * corresponde a ti, que conoces tu juego.
 */
export class Server{
    /** Timeout de lectura por defecto: 2 minutos sin recibir datos. */
    public static readonly READ_TIMEOUT_MS: number = 120000;
    /** Intervalo del heartbeat (PingDatapacket) por defecto: 15 segundos. */
    public static readonly HEARTBEAT_MS: number = 15000;

    private readonly ip: string;
    private port: number;
    private readonly timeoutMs: number;
    private readonly heartbeatMs: number;
    private listener: ConnectionListener | null = null;
    private tlsOptions: TlsOptions | undefined;
    private wsServer: WsServer | null = null;
    private running = false;
    private readonly clients: Set<Client> = new Set();
    private readonly bannedAddresses: Set<string> = new Set();
    private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

    /** Crea un servidor en ip:port. Asígnale un listener y enciéndelo con start(). */
    constructor(ip: string, port: number, timeoutMs?: number, heartbeatMs?: number){
        if(typeof ip !== "string" || ip.length === 0){
            throw new Error("Ip cannot be null or empty");
        }
        if(port < 0 || port > 65535){
            throw new Error(`Port must be between 0 and 65535. Received: ${port}`);
        }
        const timeout = timeoutMs ?? Server.READ_TIMEOUT_MS;
        const heartbeat = heartbeatMs ?? Server.HEARTBEAT_MS;
        if(timeout <= 0){
            throw new Error(`Timeout must be greater than 0. Received: ${timeout}`);
        }
        if(heartbeat < 0){
            throw new Error(`Heartbeat cannot be less than 0. Received: ${heartbeat}`);
        }
        this.ip = ip;
        this.port = port;
        this.timeoutMs = timeout;
        this.heartbeatMs = heartbeat;
    }

    /** Asigna el listener de conexión, desconexión y recepción de DataPackets de los clientes. */
    public setConnectionListener(listener: ConnectionListener): void{
        this.listener = listener;
    }

    /** Habilita TLS (wss://) con la clave y el certificado; llamar antes de start(). */
    public setTls(tls: TlsOptions): void{
        this.tlsOptions = tls;
    }

    /**
     * Enciende el servidor y empieza a aceptar conexiones. Devuelve una
     * promesa que resuelve cuando el puerto quedó en escucha (en Deno el bind
     * es asíncrono: haz `await server.start()` antes de conectar clientes).
     */
    public start(): Promise<void>{
        if(this.running){
            throw new Error("Server is already running");
        }
        this.wsServer = new WsServer();
        this.wsServer.onConnection = (conn) => this.handleConnection(conn);
        this.wsServer.isAddressAllowed = (ip) => !this.bannedAddresses.has(ip);
        const bound = new Promise<void>((resolve) => {
            this.wsServer?.start(this.ip, this.port, this.tlsOptions, () => {
                const boundPort = this.wsServer?.getPort() ?? null;
                if(this.port === 0 && boundPort !== null){
                    this.port = boundPort;
                }
                resolve();
            });
        });
        this.running = true;
        if(this.heartbeatMs > 0){
            this.heartbeatTimer = setInterval(() => this.sendHeartbeats(), this.heartbeatMs);
        }
        return bound;
    }

    /** Apaga el servidor: desconecta todos los clientes (se llama onDisconnect en cada uno). */
    public stop(): void{
        if(!this.running){
            return;
        }
        this.running = false;
        if(this.heartbeatTimer !== null){
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
        for(const client of [...this.clients]){
            client.disconnect();
        }
        this.clients.clear();
        this.wsServer?.stop();
        this.wsServer = null;
    }

    public isRunning(): boolean{
        return this.running;
    }

    /** Clientes conectados en este momento. */
    public getClients(): Client[]{
        return [...this.clients];
    }

    /**
     * Bloquea una IP: se cierran sus conexiones actuales y se rechazan sus
     * nuevas conexiones hasta que se desbloquee. Útil, por ejemplo, si desde tu
     * listener detectas un ataque (DDoS o abuso) desde una IP: la detección es
     * tuya, el bloqueo lo hace la librería.
     *
     * La IP es la cadena que devuelve Client.getIp() (dirección del host,
     * p. ej. "192.0.2.1").
     */
    public banAddress(ip: string): void{
        this.checkIp(ip);
        this.bannedAddresses.add(ip);
        for(const client of [...this.clients]){
            if(client.getIp() === ip){
                client.disconnect();
            }
        }
    }

    /** Desbloquea una IP bloqueada: podrá volver a conectarse. */
    public unbanAddress(ip: string): void{
        this.checkIp(ip);
        this.bannedAddresses.delete(ip);
    }

    /** ¿Está la IP bloqueada con banAddress()? */
    public isAddressBanned(ip: string): boolean{
        return this.bannedAddresses.has(ip);
    }

    /** IPs bloqueadas en este momento. */
    public getBannedAddresses(): string[]{
        return [...this.bannedAddresses];
    }

    private checkIp(ip: string): void{
        if(typeof ip !== "string" || ip.length === 0){
            throw new Error("Ip cannot be null or empty");
        }
    }

    public getIp(): string{
        return this.ip;
    }

    /** Puerto real en escucha (útil si se construyó con puerto 0 para elegir uno libre). */
    public getPort(): number{
        return this.port;
    }

    private handleConnection(conn: WsConnection): void{
        conn.setReceiveTimeout(this.timeoutMs);
        const client = new Client(conn, this.timeoutMs, this.heartbeatMs);
        client.internalPacketHandler = (packet) => {
            this.listener?.onPacketReceive?.(packet, client);
        };
        client.internalCloseHandler = () => {
            this.clients.delete(client);
            this.listener?.onDisconnect?.(client);
        };
        this.clients.add(client);
        this.listener?.onConnect?.(client);
    }

    private sendHeartbeats(): void{
        for(const client of [...this.clients]){
            if(client.isConnected()){
                try{
                    client.sendPacket(new PingPacket());
                }catch(e){
                    // la conexión ya se cerró
                }
            }
        }
    }
}
