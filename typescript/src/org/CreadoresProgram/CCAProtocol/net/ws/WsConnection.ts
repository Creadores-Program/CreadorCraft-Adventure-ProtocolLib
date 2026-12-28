import { Socket } from "node:net";
import { Buffer } from "node:buffer";

/** Normaliza la IP remota: quita el prefijo IPv6 de IPv4 embebido (::ffff:127.0.0.1 → 127.0.0.1). */
export function normalizeIp(address: string | undefined): string | null{
    if(address === undefined){
        return null;
    }
    if(address.startsWith("::ffff:") && address.includes(".")){
        return address.slice("::ffff:".length);
    }
    return address;
}

/** Tamaño máximo aceptado por frame binario (los DataPackets son pequeños). */
const MAX_FRAME_PAYLOAD = 64 * 1024 * 1024;

/**
 * Conexión WebSocket del lado servidor, implementada directamente sobre el
 * socket TCP (RFC 6455): handshake, frames binarios, fragmentación, ping/pong
 * y cierre elegante. Sin dependencias externas.
 */
export class WsConnection{
    private readonly socket: Socket;
    private buffer: Buffer = Buffer.alloc(0);
    private closed = false;
    private fragments: Buffer[] = [];
    private fragmentOpcode = 0;
    private closeTimer: NodeJS.Timeout | null = null;

    /** Se llama con el contenido de cada mensaje binario completo. */
    public onMessage: (data: Uint8Array) => void = () => {};
    /** Se llama una sola vez al cerrarse la conexión. */
    public onClose: () => void = () => {};

    constructor(socket: Socket, initial?: Buffer){
        this.socket = socket;
        socket.on("data", (chunk: Buffer) => this.onData(chunk));
        socket.on("close", () => this.handleSocketClosed());
        // Un listener de error es obligatorio para que un reset del cliente no tire el proceso
        socket.on("error", () => {});
        if(initial !== undefined && initial.length > 0){
            this.onData(initial);
        }
    }

    /** Timeout de lectura: cierra la conexión si no llegan datos en timeoutMs. */
    public setReceiveTimeout(timeoutMs: number): void{
        this.socket.setTimeout(timeoutMs);
        this.socket.on("timeout", () => this.close());
    }

    public getRemoteAddress(): string{
        const address = normalizeIp(this.socket.remoteAddress);
        return address === null ? "unknown" : address;
    }

    public getRemotePort(): number{
        return this.socket.remotePort ?? -1;
    }

    /** Envía un mensaje binario (un DataPacket codificado). */
    public sendBinary(data: Uint8Array): void{
        this.writeFrame(0x2, Buffer.from(data));
    }

    /** Cierre elegante: envía el frame close y destruye el socket. */
    public close(): void{
        if(this.closed){
            return;
        }
        this.closed = true;
        this.writeFrame(0x8, Buffer.from([0x03, 0xE8])); // 1000 normal closure
        this.socket.end();
        this.scheduleDestroy();
    }

    private onData(chunk: Buffer): void{
        if(this.closed){
            return;
        }
        this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
        while(!this.closed){
            const frame = this.tryParseFrame();
            if(frame === null){
                return;
            }
            this.handleFrame(frame.fin, frame.opcode, frame.payload);
        }
    }

    private tryParseFrame(): {fin: boolean, opcode: number, payload: Buffer} | null{
        const buf = this.buffer;
        if(buf.length < 2){
            return null;
        }
        const b0 = buf[0];
        const b1 = buf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        if((b0 & 0x70) !== 0 || !masked){
            // Los clientes deben mandar frames enmascarados, sin extensiones RSV
            this.fail(1002);
            return null;
        }
        let length = b1 & 0x7f;
        let offset = 2;
        if(length === 126){
            if(buf.length < 4){
                return null;
            }
            length = buf.readUInt16BE(2);
            offset = 4;
        }else if(length === 127){
            if(buf.length < 10){
                return null;
            }
            const big = buf.readBigUInt64BE(2);
            if(big > BigInt(MAX_FRAME_PAYLOAD)){
                this.fail(1009);
                return null;
            }
            length = Number(big);
            offset = 10;
        }
        const total = offset + 4 + length;
        if(buf.length < total){
            return null;
        }
        const maskKey = buf.subarray(offset, offset + 4);
        const payload = Buffer.from(buf.subarray(offset + 4, total));
        for(let i = 0; i < payload.length; i++){
            payload[i] ^= maskKey[i & 3];
        }
        this.buffer = buf.subarray(total);
        return {fin, opcode, payload};
    }

    private handleFrame(fin: boolean, opcode: number, payload: Buffer): void{
        if(opcode >= 0x8){
            // Frames de control: no se fragmentan y máximo 125 bytes
            if(!fin || payload.length > 125){
                this.fail(1002);
                return;
            }
            switch(opcode){
                case 0x8: // close: responder el cierre y terminar
                    this.writeFrame(0x8, payload);
                    this.closed = true;
                    this.socket.end();
                    this.scheduleDestroy();
                    return;
                case 0x9: // ping: responder pong
                    this.writeFrame(0xA, payload);
                    return;
                default: // pong: ignorar
                    return;
            }
        }
        if(opcode === 0x1){
            // El protocolo es estrictamente binario
            this.fail(1003);
            return;
        }
        if(opcode !== 0x2 && opcode !== 0x0){
            this.fail(1002);
            return;
        }
        if(opcode === 0x0){
            // Continuación de un mensaje fragmentado
            if(this.fragmentOpcode === 0){
                this.fail(1002);
                return;
            }
            this.fragments.push(payload);
            if(fin){
                const message = Buffer.concat(this.fragments);
                const firstOpcode = this.fragmentOpcode;
                this.fragments = [];
                this.fragmentOpcode = 0;
                if(firstOpcode === 0x2){
                    this.onMessage(message);
                }
            }
            return;
        }
        if(fin){
            this.onMessage(payload);
        }else{
            this.fragmentOpcode = opcode;
            this.fragments = [payload];
        }
    }

    /** Cierra la conexión con un código de error de protocolo. */
    private fail(code: number): void{
        if(this.closed){
            return;
        }
        this.closed = true;
        this.writeFrame(0x8, Buffer.from([(code >> 8) & 0xff, code & 0xff]));
        this.socket.end();
        this.scheduleDestroy();
    }

    private writeFrame(opcode: number, payload: Buffer): void{
        if(this.socket.destroyed){
            return;
        }
        const len = payload.length;
        if(len < 126){
            this.socket.write(Buffer.from([0x80 | opcode, len]));
        }else if(len < 65536){
            const header = Buffer.alloc(4);
            header[0] = 0x80 | opcode;
            header[1] = 126;
            header.writeUInt16BE(len, 2);
            this.socket.write(header);
        }else{
            const header = Buffer.alloc(10);
            header[0] = 0x80 | opcode;
            header[1] = 127;
            header.writeBigUInt64BE(BigInt(len), 2);
            this.socket.write(header);
        }
        this.socket.write(payload);
    }

    private scheduleDestroy(): void{
        // Nota: sin timer.unref(): en Deno los timers son numbers y no lo tienen.
        this.closeTimer = setTimeout(() => this.socket.destroy(), 1000);
    }

    private handleSocketClosed(): void{
        if(this.closeTimer !== null){
            clearTimeout(this.closeTimer);
            this.closeTimer = null;
        }
        this.closed = true;
        this.onClose();
    }
}
