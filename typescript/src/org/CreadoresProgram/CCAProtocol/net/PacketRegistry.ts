import { DataPacket } from "../datapackets/DataPacket";
import { ByteBuf } from "../datapackets/ByteBuf";
import { PingPacket } from "../datapackets/bidirectional/PingPacket";
import { DisconnectPacket } from "../datapackets/bidirectional/DisconnectPacket";
import { ChatPacket } from "../datapackets/bidirectional/ChatPacket";
import { MovePacket } from "../datapackets/bidirectional/MovePacket";
import { SetItemHandPacket } from "../datapackets/bidirectional/SetItemHandPacket";
import { LoginPacket } from "../datapackets/client/LoginPacket";
import { DonePacket } from "../datapackets/client/DonePacket";
import { UiPacket as ClientUiPacket } from "../datapackets/client/UiPacket";
import { AssetsPacket } from "../datapackets/server/AssetsPacket";
import { LevelPacket } from "../datapackets/server/LevelPacket";
import { SetAmbientPacket } from "../datapackets/server/SetAmbientPacket";
import { SetBackgroundColorPacket } from "../datapackets/server/SetBackgroundColorPacket";
import { SetBackgroundAssetPacket } from "../datapackets/server/SetBackgroundAssetPacket";
import { SetTimePacket } from "../datapackets/server/SetTimePacket";
import { SetWeatherPacket } from "../datapackets/server/SetWeatherPacket";
import { SetLiquidBlocksPacket } from "../datapackets/server/SetLiquidBlocksPacket";
import { SetVoidBlocksPacket } from "../datapackets/server/SetVoidBlocksPacket";
import { SetInventoryPacket } from "../datapackets/server/SetInventoryPacket";
import { SetPlayerEntityPacket } from "../datapackets/server/SetPlayerEntityPacket";
import { SpawnEntityPacket } from "../datapackets/server/SpawnEntityPacket";
import { SetSpawnPacket } from "../datapackets/server/SetSpawnPacket";
import { SetRubiesPacket } from "../datapackets/server/SetRubiesPacket";
import { SetXpPacket } from "../datapackets/server/SetXpPacket";
import { RemoveEntityPacket } from "../datapackets/server/RemoveEntityPacket";
import { BulkBlockUpdatePacket } from "../datapackets/server/BulkBlockUpdatePacket";
import { BlockUpdatePacket } from "../datapackets/server/BlockUpdatePacket";
import { SetItemByIndexPacket } from "../datapackets/server/SetItemByIndexPacket";
import { InteractPacket } from "../datapackets/server/InteractPacket";
import { SetSpeedPacket } from "../datapackets/server/SetSpeedPacket";
import { SetHealthPacket } from "../datapackets/server/SetHealthPacket";
import { SetGravityPacket } from "../datapackets/server/SetGravityPacket";
import { SetPausePacket } from "../datapackets/server/SetPausePacket";
import { UiPacket as ServerUiPacket } from "../datapackets/server/UiPacket";
import { PlaySoundPacket } from "../datapackets/server/PlaySoundPacket";
import { StopSoundPacket } from "../datapackets/server/StopSoundPacket";

/** Dirección en la que viaja un packet registrado. */
export enum PacketDirection{
    /** Enviado por el cliente hacia el servidor. */
    CLIENT_TO_SERVER,
    /** Enviado por el servidor hacia el cliente. */
    SERVER_TO_CLIENT,
    /** Puede ser enviado por ambos lados. */
    BIDIRECTIONAL
}

type PacketConstructor = new () => DataPacket;

/**
 * Registro oficial de DataPackets del protocolo CreadorCraft Adventure.
 *
 * Asigna los opcodes (0x01 - 0x22) a las clases de cada packet. Se usa para
 * codificar packets salientes y para decodificar los entrantes según quién
 * los envió.
 *
 * Nota: el opcode 0x1F (UIDatapacket) es bidireccional, pero cada lado envía
 * una clase distinta (server.UiPacket para mostrar UI y client.UiPacket para
 * responder), por eso la decodificación depende de quién envió el packet.
 */
export class PacketRegistry{
    /** Packets que el servidor decodifica (enviados por clientes). */
    private static readonly FROM_CLIENT = new Map<number, PacketConstructor>();
    /** Packets que el cliente decodifica (enviados por el servidor). */
    private static readonly FROM_SERVER = new Map<number, PacketConstructor>();
    /** Opcode por clase, para codificar packets salientes. */
    private static readonly OPCODE_BY_CLASS = new Map<Function, number>();

    static{
        PacketRegistry.register(0x01, PacketDirection.CLIENT_TO_SERVER, LoginPacket);
        PacketRegistry.register(0x02, PacketDirection.BIDIRECTIONAL, PingPacket);
        PacketRegistry.register(0x03, PacketDirection.BIDIRECTIONAL, DisconnectPacket);
        PacketRegistry.register(0x04, PacketDirection.SERVER_TO_CLIENT, AssetsPacket);
        PacketRegistry.register(0x05, PacketDirection.SERVER_TO_CLIENT, LevelPacket);
        PacketRegistry.register(0x06, PacketDirection.SERVER_TO_CLIENT, SetAmbientPacket);
        PacketRegistry.register(0x07, PacketDirection.SERVER_TO_CLIENT, SetBackgroundColorPacket);
        PacketRegistry.register(0x08, PacketDirection.SERVER_TO_CLIENT, SetBackgroundAssetPacket);
        PacketRegistry.register(0x09, PacketDirection.SERVER_TO_CLIENT, SetTimePacket);
        PacketRegistry.register(0x0A, PacketDirection.SERVER_TO_CLIENT, SetWeatherPacket);
        PacketRegistry.register(0x0B, PacketDirection.SERVER_TO_CLIENT, SetLiquidBlocksPacket);
        PacketRegistry.register(0x0C, PacketDirection.SERVER_TO_CLIENT, SetVoidBlocksPacket);
        PacketRegistry.register(0x0D, PacketDirection.SERVER_TO_CLIENT, SetInventoryPacket);
        PacketRegistry.register(0x0E, PacketDirection.SERVER_TO_CLIENT, SetPlayerEntityPacket);
        PacketRegistry.register(0x0F, PacketDirection.SERVER_TO_CLIENT, SpawnEntityPacket);
        PacketRegistry.register(0x10, PacketDirection.SERVER_TO_CLIENT, SetSpawnPacket);
        PacketRegistry.register(0x11, PacketDirection.CLIENT_TO_SERVER, DonePacket);
        PacketRegistry.register(0x12, PacketDirection.SERVER_TO_CLIENT, SetRubiesPacket);
        PacketRegistry.register(0x13, PacketDirection.SERVER_TO_CLIENT, SetXpPacket);
        PacketRegistry.register(0x14, PacketDirection.SERVER_TO_CLIENT, RemoveEntityPacket);
        PacketRegistry.register(0x15, PacketDirection.SERVER_TO_CLIENT, BulkBlockUpdatePacket);
        PacketRegistry.register(0x16, PacketDirection.SERVER_TO_CLIENT, BlockUpdatePacket);
        PacketRegistry.register(0x17, PacketDirection.SERVER_TO_CLIENT, SetItemByIndexPacket);
        PacketRegistry.register(0x18, PacketDirection.CLIENT_TO_SERVER, InteractPacket);
        PacketRegistry.register(0x19, PacketDirection.SERVER_TO_CLIENT, SetSpeedPacket);
        PacketRegistry.register(0x1A, PacketDirection.SERVER_TO_CLIENT, SetHealthPacket);
        PacketRegistry.register(0x1B, PacketDirection.SERVER_TO_CLIENT, SetGravityPacket);
        PacketRegistry.register(0x1C, PacketDirection.CLIENT_TO_SERVER, SetPausePacket);
        PacketRegistry.register(0x1D, PacketDirection.BIDIRECTIONAL, ChatPacket);
        PacketRegistry.register(0x1E, PacketDirection.BIDIRECTIONAL, MovePacket);
        PacketRegistry.register(0x1F, PacketDirection.SERVER_TO_CLIENT, ServerUiPacket);
        PacketRegistry.register(0x1F, PacketDirection.CLIENT_TO_SERVER, ClientUiPacket);
        PacketRegistry.register(0x20, PacketDirection.SERVER_TO_CLIENT, PlaySoundPacket);
        PacketRegistry.register(0x21, PacketDirection.SERVER_TO_CLIENT, StopSoundPacket);
        PacketRegistry.register(0x22, PacketDirection.BIDIRECTIONAL, SetItemHandPacket);
    }

    private constructor(){
    }

    /**
     * Registra un packet personalizado (o reemplaza el opcode de uno propio ya registrado).
     *
     * @param opcode opcode del packet (0x00 - 0xFF)
     * @param direction dirección en la que viaja el packet
     * @param packetClass clase del packet, debe tener un constructor sin argumentos
     */
    public static registerPacket(opcode: number, direction: PacketDirection, packetClass: PacketConstructor): void{
        if(opcode < 0 || opcode > 0xFF){
            throw new Error(`Opcode must be between 0x00 and 0xFF. Received: 0x${opcode.toString(16)}`);
        }
        PacketRegistry.register(opcode, direction, packetClass);
    }

    private static register(opcode: number, direction: PacketDirection, packetClass: PacketConstructor): void{
        if(direction !== PacketDirection.SERVER_TO_CLIENT){
            if(PacketRegistry.FROM_CLIENT.has(opcode)){
                throw new Error(`There is already a client packet registered with id 0x${opcode.toString(16)}`);
            }
            PacketRegistry.FROM_CLIENT.set(opcode, packetClass);
        }
        if(direction !== PacketDirection.CLIENT_TO_SERVER){
            if(PacketRegistry.FROM_SERVER.has(opcode)){
                throw new Error(`There is already a server packet registered with id 0x${opcode.toString(16)}`);
            }
            PacketRegistry.FROM_SERVER.set(opcode, packetClass);
        }
        const oldOpcode = PacketRegistry.OPCODE_BY_CLASS.get(packetClass);
        if(oldOpcode !== undefined && oldOpcode !== opcode){
            throw new Error(`The packet ${packetClass.name} is already registered with id 0x${oldOpcode.toString(16)}`);
        }
        PacketRegistry.OPCODE_BY_CLASS.set(packetClass, opcode);
    }

    /** Devuelve el opcode registrado de una clase de packet (busca también en superclases). */
    public static getOpcode(packetClass: Function): number{
        let ctor: unknown = packetClass;
        while(ctor !== null && ctor !== undefined){
            const opcode = PacketRegistry.OPCODE_BY_CLASS.get(ctor as Function);
            if(opcode !== undefined){
                return opcode;
            }
            ctor = Object.getPrototypeOf(ctor);
        }
        throw new Error(`Unregistered DataPacket: ${packetClass.name}`);
    }

    /**
     * Crea una instancia vacía del packet correspondiente a un opcode.
     *
     * @param opcode opcode recibido en el frame
     * @param senderIsClient true si el packet fue enviado por un cliente (el servidor decodifica así), false si lo envió el servidor (el cliente decodifica así)
     */
    public static createPacket(opcode: number, senderIsClient: boolean): DataPacket{
        const packetClass = (senderIsClient ? PacketRegistry.FROM_CLIENT : PacketRegistry.FROM_SERVER).get(opcode);
        if(packetClass === undefined){
            throw new Error(`Unknown packet id: 0x${opcode.toString(16)}`);
        }
        return new packetClass();
    }

    /** Codifica un packet en el formato de cable del protocolo: [opcode:u8][payload]. */
    public static encode(packet: DataPacket): Uint8Array{
        const buffer = new ByteBuf(64);
        buffer.writeUnsignedByte(PacketRegistry.getOpcode(packet.constructor));
        packet.write(buffer);
        return buffer.toUint8Array();
    }

    /**
     * Decodifica un packet desde [opcode:u8][payload].
     *
     * @param bytes frame recibido
     * @param senderIsClient true si lo envió un cliente, false si lo envió el servidor
     */
    public static decode(bytes: Uint8Array, senderIsClient: boolean): DataPacket{
        const buffer = new ByteBuf(bytes);
        const packet = PacketRegistry.createPacket(buffer.readUnsignedByte(), senderIsClient);
        packet.read(buffer);
        return packet;
    }
}
