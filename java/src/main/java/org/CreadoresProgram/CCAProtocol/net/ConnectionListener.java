package org.CreadoresProgram.CCAProtocol.net;

import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;

/**
 * Listener de eventos de conexión usado por {@link Server} y {@link Client}.
 * <p>
 * En el {@link Server}: {@code onConnect} y {@code onDisconnect} reciben el {@link Client}
 * que se conectó o desconectó, y {@code onPacketReceive} recibe el {@link DataPacket}
 * junto con el {@link Client} que lo envió. Ese {@link Client} no puede llamar a
 * {@code connect()}, es solo para manejar la conexión (enviar packets o desconectar).
 * <p>
 * En un {@link Client} (lado cliente): los tres eventos reciben el propio cliente y los
 * packets que llegan del servidor.
 * <p>
 * Los métodos se ejecutan en hilos de red: sincroniza tu estado compartido si es necesario.
 */
public interface ConnectionListener{
    /**
     * Se llama al establecerse la conexión.
     * En el lado servidor, con cada cliente que se conecta.
     */
    default void onConnect(Client client){}

    /**
     * Se llama al cerrarse la conexión: desconexión del otro extremo,
     * timeout de {@link Server#READ_TIMEOUT_SECONDS} sin recibir datos,
     * {@code disconnect()}, {@code stop()} del servidor o fallo de {@code connect()}.
     */
    default void onDisconnect(Client client){}

    /**
     * Se llama al recibir un {@link DataPacket}.
     * En el servidor llega el packet recibido y el {@link Client} que lo envió.
     */
    default void onPacketReceive(DataPacket packet, Client client){}
}
