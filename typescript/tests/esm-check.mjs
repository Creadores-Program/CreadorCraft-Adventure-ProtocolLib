// Verifica que el build ESM (dist/esm) carga y funciona. Es un .mjs sin
// dependencias y sin APIs exclusivas de Node, así que corre tal cual en
// Node, Deno y Bun: `node tests/esm-check.mjs` / `deno run -A ...` / `bun ...`.
import { createServer } from "node:net";
import { Server, Client, ChatPacket } from "../dist/esm/org/CreadoresProgram/CCAProtocol/index.js";

let failures = 0;

function checkEq(label, expected, actual){
    if(expected === actual){
        console.log("OK " + label);
    }else{
        failures++;
        console.log(`FAIL ${label} expected=${expected} actual=${actual}`);
    }
}

function freePort(){
    return new Promise(resolve => {
        const probe = createServer();
        probe.listen(0, "127.0.0.1", () => {
            const port = probe.address().port;
            probe.close(() => resolve(port));
        });
    });
}

function withTimeout(promise, ms){
    return Promise.race([
        promise.then(() => true, () => false),
        new Promise(resolve => setTimeout(() => resolve(false), ms))
    ]);
}

function latch(){
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    return {promise, resolve};
}

const serverDone = latch();
const clientDone = latch();

const server = new Server("127.0.0.1", await freePort(), 10000, 0);
server.setConnectionListener({
    onConnect(client){
        checkEq("esm server onConnect", true, client.isConnected());
        client.sendPacket(new ChatPacket("hola-esm"));
    },
    onPacketReceive(packet){
        checkEq("esm server recibe chat", "adios-esm", packet.msg);
        serverDone.resolve();
    }
});
await server.start();

const client = new Client("127.0.0.1", server.getPort(), 10000, 0);
client.setConnectionListener({
    onPacketReceive(packet){
        checkEq("esm client recibe chat", "hola-esm", packet.msg);
        client.sendPacket(new ChatPacket("adios-esm"));
    },
    onDisconnect(){
        clientDone.resolve();
    }
});
client.connect();

checkEq("esm intercambio completo", true, await withTimeout(serverDone.promise, 10000));
client.disconnect();
checkEq("esm client onDisconnect", true, await withTimeout(clientDone.promise, 10000));
server.stop();

if(failures === 0){
    console.log("ALL-OK");
}else{
    console.log(`ALL-FAIL (${failures} failures)`);
    if(typeof process !== "undefined" && typeof process.exit === "function"){
        process.exit(1);
    }
}
