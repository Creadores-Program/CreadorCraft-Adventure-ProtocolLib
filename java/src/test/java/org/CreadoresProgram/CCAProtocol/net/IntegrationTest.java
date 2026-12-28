package org.CreadoresProgram.CCAProtocol.net;

import org.CreadoresProgram.CCAProtocol.data.Platform;
import org.CreadoresProgram.CCAProtocol.data.Weather;
import org.CreadoresProgram.CCAProtocol.data.ui.SimpleUI;
import org.CreadoresProgram.CCAProtocol.data.ui.elements.ElementButton;
import org.CreadoresProgram.CCAProtocol.data.ui.responses.SimpleUIResponse;
import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.ChatPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.DisconnectPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.PingPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.SetItemHandPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.client.DonePacket;
import org.CreadoresProgram.CCAProtocol.datapackets.client.LoginPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.client.UiPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetHealthPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetRubiesPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetTimePacket;
import org.CreadoresProgram.CCAProtocol.datapackets.server.SetWeatherPacket;

import java.util.Arrays;
import java.util.Objects;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Test de integración de la capa de red (sin framework: solo java).
 *
 * Modos:
 * - self                  ejecuta la suite completa (registry, API, intercambio, timeout, heartbeat, stop, bloqueo de IPs)
 * - server &lt;port&gt;      arranca un servidor que intercambia la batería de packets (para el test cruzado con TS)
 * - client &lt;host&gt; &lt;port&gt; conecta a un servidor e intercambia la batería (para el test cruzado con TS)
 */
public class IntegrationTest{
    private static int failures = 0;

    private static final byte[] TICKET = {10, 20, 30, 40, 50, 60};
    private static final short LANG = 25971;
    private static final int CLIENT_BATTERY_SIZE = 5;
    private static final int SERVER_BATTERY_SIZE = 8;

    public static void main(String[] args) throws Exception{
        String mode = args.length > 0 ? args[0] : "self";
        if(mode.equals("self")){
            testRegistry();
            testApiGuards();
            testExchange();
            testServerTimeout();
            testHeartbeatKeepsAlive();
            testStop();
            testBanAddress();
        }else if(mode.equals("server")){
            runServer(Integer.parseInt(args[1]));
        }else if(mode.equals("client")){
            runClient(args[1], Integer.parseInt(args[2]));
        }else{
            System.err.println("Usage: self | server <port> | client <host> <port>");
            System.exit(2);
            return;
        }
        summary();
        System.exit(failures == 0 ? 0 : 1);
    }

    private static void summary(){
        if(failures == 0){
            System.out.println("ALL-OK");
        }else{
            System.out.println("ALL-FAIL (" + failures + " failures)");
        }
    }

    private static void testRegistry(){
        System.out.println("== testRegistry ==");
        checkEq("opcode LoginPacket", 0x01, PacketRegistry.getOpcode(LoginPacket.class));
        checkEq("opcode PingPacket", 0x02, PacketRegistry.getOpcode(PingPacket.class));
        checkEq("opcode DisconnectPacket", 0x03, PacketRegistry.getOpcode(DisconnectPacket.class));
        checkEq("opcode ChatPacket", 0x1D, PacketRegistry.getOpcode(ChatPacket.class));
        checkEq("opcode MovePacket", 0x1E, PacketRegistry.getOpcode(org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.MovePacket.class));
        checkEq("opcode SetItemHandPacket", 0x22, PacketRegistry.getOpcode(SetItemHandPacket.class));
        checkEq("opcode server UiPacket", 0x1F, PacketRegistry.getOpcode(org.CreadoresProgram.CCAProtocol.datapackets.server.UiPacket.class));
        checkEq("opcode client UiPacket", 0x1F, PacketRegistry.getOpcode(UiPacket.class));
        checkEq("create 0x22 from client", true, PacketRegistry.createPacket(0x22, true) instanceof SetItemHandPacket);
        checkEq("create 0x1F from client", true, PacketRegistry.createPacket(0x1F, true) instanceof UiPacket);
        checkEq("create 0x1F from server", true, PacketRegistry.createPacket(0x1F, false) instanceof org.CreadoresProgram.CCAProtocol.datapackets.server.UiPacket);
        try{
            PacketRegistry.createPacket(0x7F, true);
            checkEq("unknown opcode throws", true, false);
        }catch(IllegalArgumentException e){
            checkEq("unknown opcode throws", true, true);
        }
    }

    private static void testApiGuards() throws Exception{
        System.out.println("== testApiGuards ==");
        Server server = new Server("127.0.0.1", 0, 10, 0);
        AtomicReference<Client> serverSide = new AtomicReference<>();
        CountDownLatch guardsDone = new CountDownLatch(1);
        server.setConnectionListener(new ConnectionListener(){
            @Override
            public void onConnect(Client client){
                if(serverSide.compareAndSet(null, client)){
                    try{
                        client.connect();
                        checkEq("server-side connect() throws", true, false);
                    }catch(IllegalStateException e){
                        checkEq("server-side connect() throws", true, true);
                    }
                    try{
                        client.setConnectionListener(this);
                        checkEq("server-side setConnectionListener() throws", true, false);
                    }catch(IllegalStateException e){
                        checkEq("server-side setConnectionListener() throws", true, true);
                    }
                    checkEq("server-side client connected", true, client.isConnected());
                    guardsDone.countDown();
                }
            }
        });
        server.start();
        int port = server.getPort();
        checkEq("port auto asignado", true, port > 0);

        Client client = new Client("127.0.0.1", port, 10, 0);
        try{
            client.sendPacket(new PingPacket());
            checkEq("sendPacket before connect throws", true, false);
        }catch(IllegalStateException e){
            checkEq("sendPacket before connect throws", true, true);
        }
        client.setConnectionListener(new ConnectionListener(){});
        client.connect();
        try{
            client.connect();
            checkEq("double connect() throws", true, false);
        }catch(IllegalStateException e){
            checkEq("double connect() throws", true, true);
        }
        checkEq("server-side guards ejecutados", true, guardsDone.await(5, TimeUnit.SECONDS));
        checkEq("server-side client ip", "127.0.0.1", serverSide.get().getIp());
        client.disconnect();
        server.stop();
    }

    private static void testExchange() throws Exception{
        System.out.println("== testExchange ==");
        Server server = new Server("127.0.0.1", 0, 15, 0);
        CountDownLatch clientBatteryDone = new CountDownLatch(1);
        CountDownLatch serverBatteryDone = new CountDownLatch(1);
        CountDownLatch clientDisconnected = new CountDownLatch(1);
        // holder del progreso de la batería del cliente
        final int[] clientProgress = {0};
        server.setConnectionListener(new ConnectionListener(){
            @Override
            public void onConnect(Client client){
                checkEq("server onConnect con 1 cliente", 1, server.getClients().size());
                sendServerBattery(client);
            }

            @Override
            public void onPacketReceive(DataPacket packet, Client client){
                if(verifyClientBattery(packet, clientProgress)){
                    clientBatteryDone.countDown();
                    // la batería quedó verificada: cerrar (el DisconnectPacket ya fue enviado)
                    client.disconnect();
                }
            }

            @Override
            public void onDisconnect(Client client){
                checkEq("server onDisconnect", true, true);
            }
        });
        server.start();
        int port = server.getPort();

        Client client = new Client("127.0.0.1", port, 15, 0);
        final int[] serverProgress = {0};
        client.setConnectionListener(new ConnectionListener(){
            @Override
            public void onConnect(Client c){
                checkEq("client onConnect conectado", true, c.isConnected());
                sendClientBattery(c);
            }

            @Override
            public void onPacketReceive(DataPacket packet, Client c){
                if(verifyServerBattery(packet, serverProgress)){
                    serverBatteryDone.countDown();
                }
            }

            @Override
            public void onDisconnect(Client c){
                clientDisconnected.countDown();
            }
        });
        client.connect();

        checkEq("bateria del cliente verificada", true, clientBatteryDone.await(10, TimeUnit.SECONDS));
        checkEq("bateria del servidor verificada", true, serverBatteryDone.await(10, TimeUnit.SECONDS));
        checkEq("client onDisconnect tras DisconnectPacket", true, clientDisconnected.await(10, TimeUnit.SECONDS));
        checkEq("cliente desconectado al final", false, client.isConnected());
        server.stop();
    }

    private static void testServerTimeout() throws Exception{
        System.out.println("== testServerTimeout ==");
        Server server = new Server("127.0.0.1", 0, 2, 0);
        CountDownLatch timedOut = new CountDownLatch(1);
        server.setConnectionListener(new ConnectionListener(){
            @Override
            public void onDisconnect(Client client){
                timedOut.countDown();
            }
        });
        server.start();
        Client client = new Client("127.0.0.1", server.getPort(), 30, 0);
        client.setConnectionListener(new ConnectionListener(){});
        client.connect();
        checkEq("timeout del servidor cierra conexion inactiva", true, timedOut.await(8, TimeUnit.SECONDS));
        server.stop();
    }

    private static void testHeartbeatKeepsAlive() throws Exception{
        System.out.println("== testHeartbeatKeepsAlive ==");
        Server server = new Server("127.0.0.1", 0, 2, 1);
        AtomicBoolean serverDisconnected = new AtomicBoolean(false);
        server.setConnectionListener(new ConnectionListener(){
            @Override
            public void onDisconnect(Client client){
                serverDisconnected.set(true);
            }
        });
        server.start();
        Client client = new Client("127.0.0.1", server.getPort(), 30, 1);
        AtomicBoolean clientDisconnected = new AtomicBoolean(false);
        client.setConnectionListener(new ConnectionListener(){
            @Override
            public void onDisconnect(Client c){
                clientDisconnected.set(true);
            }
        });
        client.connect();
        Thread.sleep(4500);
        checkEq("heartbeat mantiene viva (servidor)", false, serverDisconnected.get());
        checkEq("heartbeat mantiene viva (cliente)", false, clientDisconnected.get());
        checkEq("cliente sigue conectado", true, client.isConnected());
        client.disconnect();
        server.stop();
    }

    private static void testStop() throws Exception{
        System.out.println("== testStop ==");
        Server server = new Server("127.0.0.1", 0, 30, 0);
        CountDownLatch connected = new CountDownLatch(1);
        CountDownLatch serverDisconnects = new CountDownLatch(1);
        CountDownLatch clientDisconnects = new CountDownLatch(1);
        server.setConnectionListener(new ConnectionListener(){
            @Override
            public void onConnect(Client client){
                connected.countDown();
            }

            @Override
            public void onDisconnect(Client client){
                serverDisconnects.countDown();
            }
        });
        server.start();
        Client client = new Client("127.0.0.1", server.getPort(), 30, 0);
        client.setConnectionListener(new ConnectionListener(){
            @Override
            public void onDisconnect(Client c){
                clientDisconnects.countDown();
            }
        });
        client.connect();
        checkEq("conectado antes de stop", true, connected.await(5, TimeUnit.SECONDS));
        Thread.sleep(300);
        checkEq("isRunning antes de stop", true, server.isRunning());
        server.stop();
        checkEq("stop dispara onDisconnect del servidor", true, serverDisconnects.await(5, TimeUnit.SECONDS));
        checkEq("stop dispara onDisconnect del cliente", true, clientDisconnects.await(5, TimeUnit.SECONDS));
        checkEq("isRunning tras stop", false, server.isRunning());
        checkEq("stop idempotente", true, stopAgain(server));
    }

    private static boolean stopAgain(Server server){
        try{
            server.stop();
            return true;
        }catch(Exception e){
            return false;
        }
    }

    private static void testBanAddress() throws Exception{
        System.out.println("== testBanAddress ==");
        Server server = new Server("127.0.0.1", 0, 30, 0);
        AtomicInteger connects = new AtomicInteger(0);
        CountDownLatch firstServerGone = new CountDownLatch(1);
        CountDownLatch firstClientGone = new CountDownLatch(1);
        server.setConnectionListener(new ConnectionListener(){
            @Override
            public void onConnect(Client client){
                connects.incrementAndGet();
            }

            @Override
            public void onDisconnect(Client client){
                firstServerGone.countDown();
            }
        });
        server.start();
        int port = server.getPort();

        checkEq("ip no bloqueada al inicio", false, server.isAddressBanned("127.0.0.1"));
        try{
            server.banAddress(null);
            checkEq("banAddress(null) lanza", true, false);
        }catch(IllegalArgumentException e){
            checkEq("banAddress(null) lanza", true, true);
        }

        Client client = new Client("127.0.0.1", port, 30, 0);
        client.setConnectionListener(new ConnectionListener(){
            @Override
            public void onDisconnect(Client c){
                firstClientGone.countDown();
            }
        });
        client.connect();
        awaitValue(connects, 1, 5000);
        checkEq("primer cliente conectado", 1, connects.get());

        // Bloquear la IP: el cliente conectado debe desconectarse
        server.banAddress("127.0.0.1");
        checkEq("isAddressBanned tras ban", true, server.isAddressBanned("127.0.0.1"));
        checkEq("getBannedAddresses contiene la ip", true, server.getBannedAddresses().contains("127.0.0.1"));
        checkEq("ban desconecta al cliente (servidor)", true, firstServerGone.await(5, TimeUnit.SECONDS));
        checkEq("ban desconecta al cliente (cliente)", true, firstClientGone.await(5, TimeUnit.SECONDS));

        // Mientras está bloqueada, una nueva conexión se rechaza sin onConnect
        AtomicBoolean rejectedConnected = new AtomicBoolean(false);
        CountDownLatch rejectedGone = new CountDownLatch(1);
        Client rejected = new Client("127.0.0.1", port, 30, 0);
        rejected.setConnectionListener(new ConnectionListener(){
            @Override
            public void onConnect(Client c){
                rejectedConnected.set(true);
            }

            @Override
            public void onDisconnect(Client c){
                rejectedGone.countDown();
            }
        });
        rejected.connect();
        checkEq("conexion de ip bloqueada rechazada", true, rejectedGone.await(5, TimeUnit.SECONDS));
        checkEq("sin onConnect para ip bloqueada", false, rejectedConnected.get());
        checkEq("sin clientes tras rechazo", true, server.getClients().isEmpty());
        checkEq("sigue habiendo 1 connect", 1, connects.get());

        // Desbloquear: la IP vuelve a poder conectarse
        server.unbanAddress("127.0.0.1");
        checkEq("isAddressBanned tras unban", false, server.isAddressBanned("127.0.0.1"));
        Client client2 = new Client("127.0.0.1", port, 30, 0);
        client2.setConnectionListener(new ConnectionListener(){});
        client2.connect();
        awaitValue(connects, 2, 5000);
        checkEq("reconecta tras desbloquear", 2, connects.get());
        client2.disconnect();
        server.stop();
    }

    /** Espera (hasta timeoutMs) a que el contador llegue a expected; devuelve su valor final. */
    private static int awaitValue(AtomicInteger counter, int expected, long timeoutMs) throws InterruptedException{
        long deadline = System.currentTimeMillis() + timeoutMs;
        while(System.currentTimeMillis() < deadline){
            if(counter.get() >= expected){
                return counter.get();
            }
            Thread.sleep(25);
        }
        return counter.get();
    }

    private static void runServer(int port) throws Exception{
        CountDownLatch clientBatteryDone = new CountDownLatch(1);
        CountDownLatch clientGone = new CountDownLatch(1);
        Server server = new Server("127.0.0.1", port, 30, 0);
        final int[] clientProgress = {0};
        server.setConnectionListener(new ConnectionListener(){
            @Override
            public void onConnect(Client client){
                sendServerBattery(client);
            }

            @Override
            public void onPacketReceive(DataPacket packet, Client client){
                if(verifyClientBattery(packet, clientProgress)){
                    clientBatteryDone.countDown();
                    // la batería quedó verificada: cerrar (el DisconnectPacket ya fue enviado)
                    client.disconnect();
                }
            }

            @Override
            public void onDisconnect(Client client){
                clientGone.countDown();
            }
        });
        server.start();
        System.out.println("SERVER-READY " + server.getPort());
        System.out.flush();
        checkEq("bateria del cliente verificada", true, clientBatteryDone.await(60, TimeUnit.SECONDS));
        checkEq("cliente desconectado", true, clientGone.await(20, TimeUnit.SECONDS));
        server.stop();
    }

    private static void runClient(String host, int port) throws Exception{
        Client client = new Client(host, port, 30, 0);
        CountDownLatch serverBatteryDone = new CountDownLatch(1);
        CountDownLatch clientGone = new CountDownLatch(1);
        final int[] serverProgress = {0};
        client.setConnectionListener(new ConnectionListener(){
            @Override
            public void onConnect(Client c){
                sendClientBattery(c);
            }

            @Override
            public void onPacketReceive(DataPacket packet, Client c){
                if(verifyServerBattery(packet, serverProgress)){
                    serverBatteryDone.countDown();
                }
            }

            @Override
            public void onDisconnect(Client c){
                clientGone.countDown();
            }
        });
        client.connect();
        checkEq("bateria del servidor verificada", true, serverBatteryDone.await(60, TimeUnit.SECONDS));
        checkEq("conexion cerrada por el servidor", true, clientGone.await(20, TimeUnit.SECONDS));
    }

    private static void sendClientBattery(Client client){
        client.sendPacket(new LoginPacket(Platform.ANDROID, LANG, TICKET));
        client.sendPacket(new ChatPacket("hola-desde-cliente"));
        client.sendPacket(new SetItemHandPacket(14));
        client.sendPacket(new DonePacket());
        client.sendPacket(new UiPacket(new SimpleUIResponse("btn1")));
    }

    private static void sendServerBattery(Client client){
        client.sendPacket(new ChatPacket("hola-desde-servidor"));
        client.sendPacket(new SetHealthPacket((byte) 55));
        client.sendPacket(new SetItemHandPacket(7));
        client.sendPacket(new SetRubiesPacket(999));
        client.sendPacket(new SetTimePacket(18000));
        client.sendPacket(new SetWeatherPacket(Weather.SNOWY));
        SimpleUI ui = new SimpleUI();
        ui.setTitle("titulo");
        ui.setContent("contenido");
        ui.addButton(new ElementButton(1, "b1"));
        ui.addButton(new ElementButton(2, "b2"));
        client.sendPacket(new org.CreadoresProgram.CCAProtocol.datapackets.server.UiPacket(ui));
        client.sendPacket(new DisconnectPacket("adios"));
    }

    /** Verifica un packet de la batería del cliente; devuelve true cuando la batería está completa. */
    private static boolean verifyClientBattery(DataPacket packet, int[] progress){
        if(packet instanceof LoginPacket){
            LoginPacket p = (LoginPacket) packet;
            checkEq("login.platform", Platform.ANDROID, p.getPlatform());
            checkEq("login.lang", (int) LANG, (int) p.getLang());
            checkArr("login.ticket", TICKET, p.getTicket());
            return bump(progress, CLIENT_BATTERY_SIZE);
        }
        if(packet instanceof ChatPacket){
            checkEq("chat.msg", "hola-desde-cliente", ((ChatPacket) packet).getMsg());
            return bump(progress, CLIENT_BATTERY_SIZE);
        }
        if(packet instanceof SetItemHandPacket){
            checkEq("itemHand.index", 14, ((SetItemHandPacket) packet).getIndex());
            return bump(progress, CLIENT_BATTERY_SIZE);
        }
        if(packet instanceof DonePacket){
            checkEq("donePacket recibido", true, true);
            return bump(progress, CLIENT_BATTERY_SIZE);
        }
        if(packet instanceof UiPacket){
            UiPacket p = (UiPacket) packet;
            SimpleUIResponse response = (SimpleUIResponse) p.getResponse();
            checkEq("uiResponse.buttonText", "btn1", response.getButtonText());
            return bump(progress, CLIENT_BATTERY_SIZE);
        }
        return false;
    }

    /** Verifica un packet de la batería del servidor; devuelve true cuando la batería está completa. */
    private static boolean verifyServerBattery(DataPacket packet, int[] progress){
        if(packet instanceof ChatPacket){
            checkEq("chat.msg", "hola-desde-servidor", ((ChatPacket) packet).getMsg());
            return bump(progress, SERVER_BATTERY_SIZE);
        }
        if(packet instanceof SetHealthPacket){
            checkEq("setHealth.health", 55, ((SetHealthPacket) packet).getHealth() & 0xFF);
            return bump(progress, SERVER_BATTERY_SIZE);
        }
        if(packet instanceof SetItemHandPacket){
            checkEq("itemHand.index", 7, ((SetItemHandPacket) packet).getIndex());
            return bump(progress, SERVER_BATTERY_SIZE);
        }
        if(packet instanceof SetRubiesPacket){
            checkEq("setRubies.rubies", 999, ((SetRubiesPacket) packet).getRubies());
            return bump(progress, SERVER_BATTERY_SIZE);
        }
        if(packet instanceof SetTimePacket){
            checkEq("setTime.time", 18000, ((SetTimePacket) packet).getTime());
            return bump(progress, SERVER_BATTERY_SIZE);
        }
        if(packet instanceof SetWeatherPacket){
            checkEq("setWeather.weather", Weather.SNOWY, ((SetWeatherPacket) packet).getWeather());
            return bump(progress, SERVER_BATTERY_SIZE);
        }
        if(packet instanceof org.CreadoresProgram.CCAProtocol.datapackets.server.UiPacket){
            org.CreadoresProgram.CCAProtocol.data.ui.UI ui = ((org.CreadoresProgram.CCAProtocol.datapackets.server.UiPacket) packet).getUi();
            SimpleUI simple = (SimpleUI) ui;
            checkEq("ui.title", "titulo", simple.getTitle());
            checkEq("ui.content", "contenido", simple.getContent());
            checkEq("ui.buttons.size", 2, simple.getButtons().size());
            checkEq("ui.button1.asset", 1, simple.getButtons().get(0).getAssetImageId());
            checkEq("ui.button1.text", "b1", simple.getButtons().get(0).getContent());
            checkEq("ui.button2.asset", 2, simple.getButtons().get(1).getAssetImageId());
            checkEq("ui.button2.text", "b2", simple.getButtons().get(1).getContent());
            return bump(progress, SERVER_BATTERY_SIZE);
        }
        if(packet instanceof DisconnectPacket){
            checkEq("disconnect.reason", "adios", ((DisconnectPacket) packet).getReason());
            return bump(progress, SERVER_BATTERY_SIZE);
        }
        return false;
    }

    private static boolean bump(int[] progress, int size){
        progress[0]++;
        return progress[0] >= size;
    }

    private static void checkEq(String label, Object expected, Object actual){
        if(Objects.equals(expected, actual)){
            System.out.println("OK " + label);
        }else{
            failures++;
            System.out.println("FAIL " + label + " expected=" + expected + " actual=" + actual);
        }
    }

    private static void checkArr(String label, byte[] expected, byte[] actual){
        if(Arrays.equals(expected, actual)){
            System.out.println("OK " + label);
        }else{
            failures++;
            System.out.println("FAIL " + label + " expected=" + Arrays.toString(expected) + " actual=" + Arrays.toString(actual));
        }
    }
}
