'use strict';
/**
 * Test de integración de la capa de red TypeScript (sin framework).
 *
 * Modos:
 * - self                  ejecuta la suite completa (registry, API, intercambio, timeout, heartbeat, stop, bloqueo de IPs)
 * - server <port>         arranca un servidor que intercambia la batería de packets (para el test cruzado con Java)
 * - client <host> <port>  conecta a un servidor e intercambia la batería (para el test cruzado con Java)
 */
const {
    Server, Client, ConnectionListener, PacketRegistry, PacketDirection,
    PingPacket, DisconnectPacket, ChatPacket, MovePacket, SetItemHandPacket,
    LoginPacket, DonePacket, ClientUiPacket,
    SetHealthPacket, SetRubiesPacket, SetTimePacket, SetWeatherPacket, ServerUiPacket,
    Platform, Weather, SimpleUI, ElementButton, SimpleUIResponse
} = require("../dist/cjs/org/CreadoresProgram/CCAProtocol/index.js");

const TICKET = new Uint8Array([10, 20, 30, 40, 50, 60]);
const LANG = 25971;
const CLIENT_BATTERY_SIZE = 5;
const SERVER_BATTERY_SIZE = 8;

let failures = 0;

function checkEq(label, expected, actual){
    const same = expected === actual || (Number.isInteger(expected) && Number.isInteger(actual) && expected === actual);
    if(same){
        console.log("OK " + label);
    }else{
        failures++;
        console.log(`FAIL ${label} expected=${expected} actual=${actual}`);
    }
}

function checkArr(label, expected, actual){
    const same = expected.length === actual.length && expected.every((v, i) => v === actual[i]);
    if(same){
        console.log("OK " + label);
    }else{
        failures++;
        console.log(`FAIL ${label} expected=[${expected}] actual=[${actual}]`);
    }
}

function summary(){
    if(failures === 0){
        console.log("ALL-OK");
    }else{
        console.log(`ALL-FAIL (${failures} failures)`);
    }
}

function testRegistry(){
    console.log("== testRegistry ==");
    checkEq("opcode LoginPacket", 0x01, PacketRegistry.getOpcode(LoginPacket));
    checkEq("opcode PingPacket", 0x02, PacketRegistry.getOpcode(PingPacket));
    checkEq("opcode DisconnectPacket", 0x03, PacketRegistry.getOpcode(DisconnectPacket));
    checkEq("opcode ChatPacket", 0x1D, PacketRegistry.getOpcode(ChatPacket));
    checkEq("opcode MovePacket", 0x1E, PacketRegistry.getOpcode(MovePacket));
    checkEq("opcode SetItemHandPacket", 0x22, PacketRegistry.getOpcode(SetItemHandPacket));
    checkEq("opcode server UiPacket", 0x1F, PacketRegistry.getOpcode(ServerUiPacket));
    checkEq("opcode client UiPacket", 0x1F, PacketRegistry.getOpcode(ClientUiPacket));
    checkEq("create 0x22 from client", true, PacketRegistry.createPacket(0x22, true) instanceof SetItemHandPacket);
    checkEq("create 0x1F from client", true, PacketRegistry.createPacket(0x1F, true) instanceof ClientUiPacket);
    checkEq("create 0x1F from server", true, PacketRegistry.createPacket(0x1F, false) instanceof ServerUiPacket);
    try{
        PacketRegistry.createPacket(0x7F, true);
        checkEq("unknown opcode throws", true, false);
    }catch(e){
        checkEq("unknown opcode throws", true, true);
    }
}

async function testApiGuards(){
    console.log("== testApiGuards ==");
    const freePort = await getFreePort();
    const server = new Server("127.0.0.1", freePort, 10000, 0);
    const guardsDone = {promise: null};
    guardsDone.promise = new Promise(resolve => { guardsDone.resolve = resolve; });
    server.setConnectionListener({
        onConnect(client){
            try{
                client.connect();
                checkEq("server-side connect() throws", true, false);
            }catch(e){
                checkEq("server-side connect() throws", true, e instanceof Error && e.message.includes("cannot be connected"));
            }
            try{
                client.setConnectionListener(this);
                checkEq("server-side setConnectionListener() throws", true, false);
            }catch(e){
                checkEq("server-side setConnectionListener() throws", true, e instanceof Error && e.message.includes("cannot have its own listener"));
            }
            checkEq("server-side client connected", true, client.isConnected());
            guardsDone.resolve(client);
        }
    });
    await server.start();
    const port = server.getPort();
    checkEq("port en escucha", true, port === freePort && port > 0);

    const client = new Client("127.0.0.1", port, 10000, 0);
    try{
        client.sendPacket(new PingPacket());
        checkEq("sendPacket before connect throws", true, false);
    }catch(e){
        checkEq("sendPacket before connect throws", true, e.message.includes("not connected"));
    }
    client.setConnectionListener({});
    client.connect();
    try{
        client.connect();
        checkEq("double connect() throws", true, false);
    }catch(e){
        checkEq("double connect() throws", true, e.message.includes("once per Client"));
    }
    const serverSide = await Promise.race([guardsDone.promise, sleep(5000).then(() => null)]);
    checkEq("server-side guards ejecutados", true, serverSide !== null);
    checkEq("server-side client ip", "127.0.0.1", serverSide !== null ? serverSide.getIp() : "timeout");
    client.disconnect();
    server.stop();
}

async function testExchange(){
    console.log("== testExchange ==");
    const server = new Server("127.0.0.1", await getFreePort(), 15000, 0);
    const clientBatteryDone = {promise: null};
    const serverBatteryDone = {promise: null};
    const clientDisconnected = {promise: null};
    clientBatteryDone.promise = new Promise(r => { clientBatteryDone.resolve = r; });
    serverBatteryDone.promise = new Promise(r => { serverBatteryDone.resolve = r; });
    clientDisconnected.promise = new Promise(r => { clientDisconnected.resolve = r; });
    const clientProgress = {count: 0};

    server.setConnectionListener({
        onConnect(client){
            checkEq("server onConnect con 1 cliente", 1, server.getClients().length);
            sendServerBattery(client);
        },
        onPacketReceive(packet, client){
            if(verifyClientBattery(packet, clientProgress)){
                clientBatteryDone.resolve();
                // la batería quedó verificada: cerrar (el DisconnectPacket ya fue enviado)
                client.disconnect();
            }
        },
        onDisconnect(){
            checkEq("server onDisconnect", true, true);
        }
    });
    await server.start();
    const port = server.getPort();

    const client = new Client("127.0.0.1", port, 15000, 0);
    const serverProgress = {count: 0};
    client.setConnectionListener({
        onConnect(c){
            checkEq("client onConnect conectado", true, c.isConnected());
            sendClientBattery(c);
        },
        onPacketReceive(packet){
            if(verifyServerBattery(packet, serverProgress)){
                serverBatteryDone.resolve();
            }
        },
        onDisconnect(){
            clientDisconnected.resolve();
        }
    });
    client.connect();

    checkEq("bateria del cliente verificada", true, await withTimeout(clientBatteryDone.promise, 10000));
    checkEq("bateria del servidor verificada", true, await withTimeout(serverBatteryDone.promise, 10000));
    checkEq("client onDisconnect tras DisconnectPacket", true, await withTimeout(clientDisconnected.promise, 10000));
    checkEq("cliente desconectado al final", false, client.isConnected());
    server.stop();
}

async function testServerTimeout(){
    console.log("== testServerTimeout ==");
    const server = new Server("127.0.0.1", await getFreePort(), 2000, 0);
    const timedOut = {promise: null};
    timedOut.promise = new Promise(r => { timedOut.resolve = r; });
    server.setConnectionListener({
        onDisconnect(){
            timedOut.resolve();
        }
    });
    await server.start();
    const client = new Client("127.0.0.1", server.getPort(), 30000, 0);
    client.setConnectionListener({});
    client.connect();
    checkEq("timeout del servidor cierra conexion inactiva", true, await withTimeout(timedOut.promise, 8000));
    server.stop();
}

async function testHeartbeatKeepsAlive(){
    console.log("== testHeartbeatKeepsAlive ==");
    const server = new Server("127.0.0.1", await getFreePort(), 2000, 1000);
    let serverDisconnected = false;
    server.setConnectionListener({
        onDisconnect(){
            serverDisconnected = true;
        }
    });
    await server.start();
    const client = new Client("127.0.0.1", server.getPort(), 30000, 1000);
    let clientDisconnected = false;
    client.setConnectionListener({
        onDisconnect(){
            clientDisconnected = true;
        }
    });
    client.connect();
    await sleep(4500);
    checkEq("heartbeat mantiene viva (servidor)", false, serverDisconnected);
    checkEq("heartbeat mantiene viva (cliente)", false, clientDisconnected);
    checkEq("cliente sigue conectado", true, client.isConnected());
    client.disconnect();
    server.stop();
}

async function testStop(){
    console.log("== testStop ==");
    const server = new Server("127.0.0.1", await getFreePort(), 30000, 0);
    const connected = {promise: null};
    const serverDisconnects = {promise: null};
    const clientDisconnects = {promise: null};
    connected.promise = new Promise(r => { connected.resolve = r; });
    serverDisconnects.promise = new Promise(r => { serverDisconnects.resolve = r; });
    clientDisconnects.promise = new Promise(r => { clientDisconnects.resolve = r; });
    server.setConnectionListener({
        onConnect(){
            connected.resolve();
        },
        onDisconnect(){
            serverDisconnects.resolve();
        }
    });
    await server.start();
    const client = new Client("127.0.0.1", server.getPort(), 30000, 0);
    client.setConnectionListener({
        onDisconnect(){
            clientDisconnects.resolve();
        }
    });
    client.connect();
    checkEq("conectado antes de stop", true, await withTimeout(connected.promise, 5000));
    await sleep(300);
    checkEq("isRunning antes de stop", true, server.isRunning());
    server.stop();
    checkEq("stop dispara onDisconnect del servidor", true, await withTimeout(serverDisconnects.promise, 5000));
    checkEq("stop dispara onDisconnect del cliente", true, await withTimeout(clientDisconnects.promise, 5000));
    checkEq("isRunning tras stop", false, server.isRunning());
    server.stop();
    checkEq("stop idempotente", true, true);
}

async function testBanAddress(){
    console.log("== testBanAddress ==");
    const server = new Server("127.0.0.1", await getFreePort(), 30000, 0);
    const state = {connects: 0, serverGone: false, clientGone: false};
    server.setConnectionListener({
        onConnect(){
            state.connects++;
        },
        onDisconnect(){
            state.serverGone = true;
        }
    });
    await server.start();
    const port = server.getPort();

    checkEq("ip no bloqueada al inicio", false, server.isAddressBanned("127.0.0.1"));
    try{
        server.banAddress(null);
        checkEq("banAddress(null) lanza", true, false);
    }catch(e){
        checkEq("banAddress(null) lanza", true, e instanceof Error && e.message.includes("null or empty"));
    }

    const client = new Client("127.0.0.1", port, 30000, 0);
    client.setConnectionListener({
        onDisconnect(){
            state.clientGone = true;
        }
    });
    client.connect();
    await waitFor(() => state.connects === 1, 5000);
    checkEq("primer cliente conectado", 1, state.connects);

    // Bloquear la IP: el cliente conectado debe desconectarse
    server.banAddress("127.0.0.1");
    checkEq("isAddressBanned tras ban", true, server.isAddressBanned("127.0.0.1"));
    checkEq("getBannedAddresses contiene la ip", true, server.getBannedAddresses().includes("127.0.0.1"));
    await waitFor(() => state.clientGone && state.serverGone, 5000);
    checkEq("ban desconecta al cliente (cliente)", true, state.clientGone);
    checkEq("ban desconecta al cliente (servidor)", true, state.serverGone);

    // Mientras está bloqueada, una nueva conexión se rechaza sin onConnect
    const rejected = new Client("127.0.0.1", port, 30000, 0);
    let rejectedConnected = false;
    let rejectedGone = false;
    rejected.setConnectionListener({
        onConnect(){
            rejectedConnected = true;
        },
        onDisconnect(){
            rejectedGone = true;
        }
    });
    rejected.connect();
    await waitFor(() => rejectedGone, 5000);
    checkEq("conexion de ip bloqueada rechazada", true, rejectedGone);
    checkEq("sin onConnect para ip bloqueada", false, rejectedConnected);
    checkEq("sin clientes tras rechazo", true, server.getClients().length === 0);
    checkEq("sigue habiendo 1 connect", 1, state.connects);

    // Desbloquear: la IP vuelve a poder conectarse
    server.unbanAddress("127.0.0.1");
    checkEq("isAddressBanned tras unban", false, server.isAddressBanned("127.0.0.1"));
    const client2 = new Client("127.0.0.1", port, 30000, 0);
    client2.setConnectionListener({});
    client2.connect();
    await waitFor(() => state.connects === 2, 5000);
    checkEq("reconecta tras desbloquear", 2, state.connects);
    client2.disconnect();
    server.stop();
}

async function runServer(port){
    const server = new Server("127.0.0.1", port, 30000, 0);
    const clientBatteryDone = {promise: null};
    const clientGone = {promise: null};
    clientBatteryDone.promise = new Promise(r => { clientBatteryDone.resolve = r; });
    clientGone.promise = new Promise(r => { clientGone.resolve = r; });
    const clientProgress = {count: 0};
    server.setConnectionListener({
        onConnect(client){
            sendServerBattery(client);
        },
        onPacketReceive(packet, client){
            if(verifyClientBattery(packet, clientProgress)){
                clientBatteryDone.resolve();
                client.disconnect();
            }
        },
        onDisconnect(){
            clientGone.resolve();
        }
    });
    await server.start();
    console.log("SERVER-READY " + server.getPort());
    checkEq("bateria del cliente verificada", true, await withTimeout(clientBatteryDone.promise, 60000));
    checkEq("cliente desconectado", true, await withTimeout(clientGone.promise, 20000));
    server.stop();
}

async function runClient(host, port){
    const client = new Client(host, port, 30000, 0);
    const serverBatteryDone = {promise: null};
    const clientGone = {promise: null};
    serverBatteryDone.promise = new Promise(r => { serverBatteryDone.resolve = r; });
    clientGone.promise = new Promise(r => { clientGone.resolve = r; });
    const serverProgress = {count: 0};
    client.setConnectionListener({
        onConnect(c){
            sendClientBattery(c);
        },
        onPacketReceive(packet){
            if(verifyServerBattery(packet, serverProgress)){
                serverBatteryDone.resolve();
            }
        },
        onDisconnect(){
            clientGone.resolve();
        }
    });
    client.connect();
    checkEq("bateria del servidor verificada", true, await withTimeout(serverBatteryDone.promise, 60000));
    checkEq("conexion cerrada por el servidor", true, await withTimeout(clientGone.promise, 20000));
}

function sendClientBattery(client){
    client.sendPacket(new LoginPacket(Platform.ANDROID, LANG, TICKET));
    client.sendPacket(new ChatPacket("hola-desde-cliente"));
    client.sendPacket(new SetItemHandPacket(14));
    client.sendPacket(new DonePacket());
    client.sendPacket(new ClientUiPacket(new SimpleUIResponse("btn1")));
}

function sendServerBattery(client){
    client.sendPacket(new ChatPacket("hola-desde-servidor"));
    client.sendPacket(new SetHealthPacket(55));
    client.sendPacket(new SetItemHandPacket(7));
    client.sendPacket(new SetRubiesPacket(999));
    client.sendPacket(new SetTimePacket(18000));
    client.sendPacket(new SetWeatherPacket(Weather.SNOWY));
    const ui = new SimpleUI();
    ui.title = "titulo";
    ui.content = "contenido";
    ui.addButton(new ElementButton(1, "b1"));
    ui.addButton(new ElementButton(2, "b2"));
    client.sendPacket(new ServerUiPacket(ui));
    client.sendPacket(new DisconnectPacket("adios"));
}

function verifyClientBattery(packet, progress){
    if(packet instanceof LoginPacket){
        checkEq("login.platform", Platform.ANDROID, packet.platform);
        checkEq("login.lang", LANG, packet.lang);
        checkArr("login.ticket", TICKET, packet.ticket);
        return bump(progress, CLIENT_BATTERY_SIZE);
    }
    if(packet instanceof ChatPacket){
        checkEq("chat.msg", "hola-desde-cliente", packet.msg);
        return bump(progress, CLIENT_BATTERY_SIZE);
    }
    if(packet instanceof SetItemHandPacket){
        checkEq("itemHand.index", 14, packet.index);
        return bump(progress, CLIENT_BATTERY_SIZE);
    }
    if(packet instanceof DonePacket){
        checkEq("donePacket recibido", true, true);
        return bump(progress, CLIENT_BATTERY_SIZE);
    }
    if(packet instanceof ClientUiPacket){
        checkEq("uiResponse.buttonText", "btn1", packet.response.buttonText);
        return bump(progress, CLIENT_BATTERY_SIZE);
    }
    return false;
}

function verifyServerBattery(packet, progress){
    if(packet instanceof ChatPacket){
        checkEq("chat.msg", "hola-desde-servidor", packet.msg);
        return bump(progress, SERVER_BATTERY_SIZE);
    }
    if(packet instanceof SetHealthPacket){
        checkEq("setHealth.health", 55, packet.health);
        return bump(progress, SERVER_BATTERY_SIZE);
    }
    if(packet instanceof SetItemHandPacket){
        checkEq("itemHand.index", 7, packet.index);
        return bump(progress, SERVER_BATTERY_SIZE);
    }
    if(packet instanceof SetRubiesPacket){
        checkEq("setRubies.rubies", 999, packet.rubies);
        return bump(progress, SERVER_BATTERY_SIZE);
    }
    if(packet instanceof SetTimePacket){
        checkEq("setTime.time", 18000, packet.time);
        return bump(progress, SERVER_BATTERY_SIZE);
    }
    if(packet instanceof SetWeatherPacket){
        checkEq("setWeather.weather", Weather.SNOWY, packet.weather);
        return bump(progress, SERVER_BATTERY_SIZE);
    }
    if(packet instanceof ServerUiPacket){
        const ui = packet.ui;
        checkEq("ui.title", "titulo", ui.title);
        checkEq("ui.content", "contenido", ui.content);
        checkEq("ui.buttons.size", 2, ui.buttons.length);
        checkEq("ui.button1.asset", 1, ui.buttons[0].assetImageId);
        checkEq("ui.button1.text", "b1", ui.buttons[0].content);
        checkEq("ui.button2.asset", 2, ui.buttons[1].assetImageId);
        checkEq("ui.button2.text", "b2", ui.buttons[1].content);
        return bump(progress, SERVER_BATTERY_SIZE);
    }
    if(packet instanceof DisconnectPacket){
        checkEq("disconnect.reason", "adios", packet.reason);
        return bump(progress, SERVER_BATTERY_SIZE);
    }
    return false;
}

function bump(progress, size){
    progress.count++;
    return progress.count >= size;
}

function sleep(ms){
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** Espera (hasta ms) a que la condición sea true; devuelve su valor final. */
async function waitFor(predicate, ms){
    const deadline = Date.now() + ms;
    while(Date.now() < deadline){
        if(predicate()){
            return true;
        }
        await sleep(25);
    }
    return predicate();
}

function getFreePort(){
    const net = require("net");
    return new Promise(resolve => {
        const probe = net.createServer();
        probe.listen(0, "127.0.0.1", () => {
            const port = probe.address().port;
            probe.close(() => resolve(port));
        });
    });
}

function withTimeout(promise, ms){
    return Promise.race([
        promise.then(() => true, () => false),
        sleep(ms).then(() => false)
    ]);
}

async function main(){
    const mode = process.argv[2] ?? "self";
    if(mode === "self"){
        testRegistry();
        await testApiGuards();
        await testExchange();
        await testServerTimeout();
        await testHeartbeatKeepsAlive();
        await testStop();
        await testBanAddress();
    }else if(mode === "server"){
        await runServer(parseInt(process.argv[3], 10));
    }else if(mode === "client"){
        await runClient(process.argv[3], parseInt(process.argv[4], 10));
    }else{
        console.error("Usage: self | server <port> | client <host> <port>");
        process.exitCode = 2;
        return;
    }
    summary();
    process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
