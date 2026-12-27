package org.CreadoresProgram.CCAProtocol.net;

import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.ChatPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.DisconnectPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.MovePacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.PingPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.SetItemHandPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.client.DonePacket;
import org.CreadoresProgram.CCAProtocol.datapackets.client.LoginPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.client.UiPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.AssetsPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.BlockUpdatePacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.BulkBlockUpdatePacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.InteractPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.LevelPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.PlaySoundPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.RemoveEntityPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetAmbientPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetBackgroundAssetPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetBackgroundColorPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetGravityPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetHealthPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetInventoryPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetItemByIndexPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetLiquidBlocksPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetPausePacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetPlayerEntityPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetRubiesPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetSpawnPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetSpeedPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetTimePacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetVoidBlocksPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetWeatherPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetXpPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SpawnEntityPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.StopSoundPacket;

import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;

import java.io.IOException;
import java.lang.reflect.Constructor;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * Registro oficial de DataPackets del protocolo CreadorCraft Adventure.
 * <p>
 * Asigna los opcodes (0x01 - 0x22) a las clases de cada packet. Se usa para codificar
 * packets salientes y para decodificar los entrantes según quién los envió.
 * <p>
 * Nota: el opcode 0x1F (UIDatapacket) es bidireccional, pero cada lado envía una clase
 * distinta ({@code server.UiPacket} para mostrar UI y {@code client.UiPacket} para responder),
 * por eso la decodificación depende de quién envió el packet.
 */
public final class PacketRegistry{
    /** Dirección en la que viaja un packet registrado. */
    public enum PacketDirection{
        /** Enviado por el cliente hacia el servidor. */
        CLIENT_TO_SERVER,
        /** Enviado por el servidor hacia el cliente. */
        SERVER_TO_CLIENT,
        /** Puede ser enviado por ambos lados. */
        BIDIRECTIONAL
    }

    /** Packets que el servidor decodifica (enviados por clientes). */
    private static final Map<Integer, Supplier<DataPacket>> FROM_CLIENT = new ConcurrentHashMap<>();
    /** Packets que el cliente decodifica (enviados por el servidor). */
    private static final Map<Integer, Supplier<DataPacket>> FROM_SERVER = new ConcurrentHashMap<>();
    /** Opcode por clase, para codificar packets salientes. */
    private static final Map<Class<?>, Integer> OPCODE_BY_CLASS = new ConcurrentHashMap<>();

    static{
        register(0x01, PacketDirection.CLIENT_TO_SERVER, LoginPacket.class);
        register(0x02, PacketDirection.BIDIRECTIONAL, PingPacket.class);
        register(0x03, PacketDirection.BIDIRECTIONAL, DisconnectPacket.class);
        register(0x04, PacketDirection.SERVER_TO_CLIENT, AssetsPacket.class);
        register(0x05, PacketDirection.SERVER_TO_CLIENT, LevelPacket.class);
        register(0x06, PacketDirection.SERVER_TO_CLIENT, SetAmbientPacket.class);
        register(0x07, PacketDirection.SERVER_TO_CLIENT, SetBackgroundColorPacket.class);
        register(0x08, PacketDirection.SERVER_TO_CLIENT, SetBackgroundAssetPacket.class);
        register(0x09, PacketDirection.SERVER_TO_CLIENT, SetTimePacket.class);
        register(0x0A, PacketDirection.SERVER_TO_CLIENT, SetWeatherPacket.class);
        register(0x0B, PacketDirection.SERVER_TO_CLIENT, SetLiquidBlocksPacket.class);
        register(0x0C, PacketDirection.SERVER_TO_CLIENT, SetVoidBlocksPacket.class);
        register(0x0D, PacketDirection.SERVER_TO_CLIENT, SetInventoryPacket.class);
        register(0x0E, PacketDirection.SERVER_TO_CLIENT, SetPlayerEntityPacket.class);
        register(0x0F, PacketDirection.SERVER_TO_CLIENT, SpawnEntityPacket.class);
        register(0x10, PacketDirection.SERVER_TO_CLIENT, SetSpawnPacket.class);
        register(0x11, PacketDirection.CLIENT_TO_SERVER, DonePacket.class);
        register(0x12, PacketDirection.SERVER_TO_CLIENT, SetRubiesPacket.class);
        register(0x13, PacketDirection.SERVER_TO_CLIENT, SetXpPacket.class);
        register(0x14, PacketDirection.SERVER_TO_CLIENT, RemoveEntityPacket.class);
        register(0x15, PacketDirection.SERVER_TO_CLIENT, BulkBlockUpdatePacket.class);
        register(0x16, PacketDirection.SERVER_TO_CLIENT, BlockUpdatePacket.class);
        register(0x17, PacketDirection.SERVER_TO_CLIENT, SetItemByIndexPacket.class);
        register(0x18, PacketDirection.CLIENT_TO_SERVER, InteractPacket.class);
        register(0x19, PacketDirection.SERVER_TO_CLIENT, SetSpeedPacket.class);
        register(0x1A, PacketDirection.SERVER_TO_CLIENT, SetHealthPacket.class);
        register(0x1B, PacketDirection.SERVER_TO_CLIENT, SetGravityPacket.class);
        register(0x1C, PacketDirection.CLIENT_TO_SERVER, SetPausePacket.class);
        register(0x1D, PacketDirection.BIDIRECTIONAL, ChatPacket.class);
        register(0x1E, PacketDirection.BIDIRECTIONAL, MovePacket.class);
        register(0x1F, PacketDirection.SERVER_TO_CLIENT, org.CreadoresProgram.CCAProtocol.datapackets.server.UiPacket.class);
        register(0x1F, PacketDirection.CLIENT_TO_SERVER, UiPacket.class);
        register(0x20, PacketDirection.SERVER_TO_CLIENT, PlaySoundPacket.class);
        register(0x21, PacketDirection.SERVER_TO_CLIENT, StopSoundPacket.class);
        register(0x22, PacketDirection.BIDIRECTIONAL, SetItemHandPacket.class);
    }

    private PacketRegistry(){
    }

    /**
     * Registra un packet personalizado (o reemplaza el opcode de uno propio ya registrado).
     *
     * @param opcode opcode del packet (0x00 - 0xFF)
     * @param direction dirección en la que viaja el packet
     * @param packetClass clase del packet, debe tener un constructor sin argumentos
     */
    public static synchronized void registerPacket(int opcode, PacketDirection direction, Class<? extends DataPacket> packetClass){
        if(opcode < 0 || opcode > 0xFF){
            throw new IllegalArgumentException("Opcode must be between 0x00 and 0xFF. Received: 0x" + Integer.toHexString(opcode));
        }
        register(opcode, direction, packetClass);
    }

    private static synchronized void register(int opcode, PacketDirection direction, Class<? extends DataPacket> packetClass){
        Supplier<DataPacket> supplier = newSupplier(packetClass);
        if(direction != PacketDirection.SERVER_TO_CLIENT){
            if(FROM_CLIENT.put(opcode, supplier) != null){
                FROM_CLIENT.remove(opcode);
                throw new IllegalStateException("There is already a client packet registered with id 0x" + Integer.toHexString(opcode));
            }
        }
        if(direction != PacketDirection.CLIENT_TO_SERVER){
            if(FROM_SERVER.put(opcode, supplier) != null){
                FROM_SERVER.remove(opcode);
                throw new IllegalStateException("There is already a server packet registered with id 0x" + Integer.toHexString(opcode));
            }
        }
        Integer oldOpcode = OPCODE_BY_CLASS.put(packetClass, opcode);
        if(oldOpcode != null && oldOpcode != opcode){
            OPCODE_BY_CLASS.put(packetClass, oldOpcode);
            throw new IllegalStateException("The packet " + packetClass.getName() + " is already registered with id 0x" + Integer.toHexString(oldOpcode));
        }
    }

    /** Devuelve el opcode registrado de una clase de packet (busca también en superclases). */
    public static int getOpcode(Class<? extends DataPacket> packetClass){
        for(Class<?> c = packetClass; c != null; c = c.getSuperclass()){
            Integer opcode = OPCODE_BY_CLASS.get(c);
            if(opcode != null){
                return opcode;
            }
        }
        throw new IllegalArgumentException("Unregistered DataPacket: " + packetClass.getName());
    }

    /**
     * Crea una instancia vacía del packet correspondiente a un opcode.
     *
     * @param opcode opcode recibido en el frame
     * @param senderIsClient true si el packet fue enviado por un cliente (el servidor decodifica así), false si lo envió el servidor (el cliente decodifica así)
     */
    public static DataPacket createPacket(int opcode, boolean senderIsClient){
        Supplier<DataPacket> supplier = (senderIsClient ? FROM_CLIENT : FROM_SERVER).get(opcode);
        if(supplier == null){
            throw new IllegalArgumentException("Unknown packet id: 0x" + Integer.toHexString(opcode));
        }
        return supplier.get();
    }

    /**
     * Codifica un packet en el formato de cable del protocolo: [opcode:u8][payload].
     */
    public static ByteBuf encode(DataPacket packet) throws IOException{
        ByteBuf buffer = Unpooled.buffer();
        buffer.writeByte(getOpcode(packet.getClass()));
        packet.write(buffer);
        return buffer;
    }

    /**
     * Decodifica un packet desde [opcode:u8][payload].
     *
     * @param buffer frame recibido sin consumir
     * @param senderIsClient true si lo envió un cliente, false si lo envió el servidor
     */
    public static DataPacket decode(ByteBuf buffer, boolean senderIsClient) throws IOException{
        DataPacket packet = createPacket(buffer.readUnsignedByte(), senderIsClient);
        packet.read(buffer);
        return packet;
    }

    private static Supplier<DataPacket> newSupplier(Class<? extends DataPacket> packetClass){
        final Constructor<? extends DataPacket> constructor;
        try{
            constructor = packetClass.getDeclaredConstructor();
        }catch(NoSuchMethodException e){
            throw new IllegalArgumentException("The packet " + packetClass.getName() + " must have a no-args constructor", e);
        }
        constructor.setAccessible(true);
        return () -> {
            try{
                return constructor.newInstance();
            }catch(ReflectiveOperationException e){
                throw new IllegalStateException("Failed to create packet " + packetClass.getName(), e);
            }
        };
    }
}
