import { Client } from "./Client";
import { DataPacket } from "../datapackets/DataPacket";

/**
 * Listener de eventos de conexión usado por Server y Client.
 *
 * En el Server: onConnect y onDisconnect reciben el Client que se conectó o
 * desconectó, y onPacketReceive recibe el DataPacket junto con el Client que
 * lo envió. Ese Client no puede llamar a connect(): es solo para manejar la
 * conexión (enviar packets o desconectar).
 *
 * En un Client (lado cliente): los tres eventos reciben el propio cliente y
 * los packets que llegan del servidor.
 */
export interface ConnectionListener{
    /** Se llama al establecerse la conexión. */
    onConnect?(client: Client): void;
    /** Se llama al cerrarse la conexión (desconexión, timeout de 2 minutos sin datos, disconnect(), stop() o fallo de connect()). */
    onDisconnect?(client: Client): void;
    /** Se llama al recibir un DataPacket del otro extremo. */
    onPacketReceive?(packet: DataPacket, client: Client): void;
}
