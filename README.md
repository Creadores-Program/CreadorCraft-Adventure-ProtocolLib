# CreadorCraft-Adventure-ProtocolLib

Use the CreatorCraft Adventure network protocol to your liking / Usa el protocolo de red de CreadorCraft Adventure a tu gusto.

Implementaciones **Java** (Netty) y **TypeScript** (sin dependencias) de la capa de red del protocolo: `Server`, `Client` (uso doble), `ConnectionListener`, `PacketRegistry` y todos los DataPackets oficiales.

El transporte es **WebSocket** (`ws://`, u opcionalmente `wss://` con TLS), como especifica el [protocolo oficial](https://github.com/Creadores-Program/CreadorCraft-Adventure-Protocol-Doc). Cada mensaje binario es un DataPacket: `[opcode:u8][payload]`.

## Uso en Java

### Servidor

```java
import org.CreadoresProgram.CCAProtocol.net.*;
import org.CreadoresProgram.CCAProtocol.data.*;
import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.ChatPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.client.LoginPacket;

Server server = new Server("0.0.0.0", 3984);//ip, port
server.setConnectionListener(new ConnectionListener(){
    @Override
    public void onConnect(Client client){
        // Un cliente se conectó: ya está listo para recibir packets
        client.sendPacket(new ChatPacket("Bienvenido!"));
    }
    @Override
    public void onDisconnect(Client client){
        System.out.println("Se fue " + client.getAddress());
    }
    @Override
    public void onPacketReceive(DataPacket packet, Client client){
        if(packet instanceof ChatPacket){
            System.out.println("Chat: " + ((ChatPacket) packet).getMsg());
        }
    }
});
server.start();
// ...
server.stop();// apagar
```

### Cliente

```java
import org.CreadoresProgram.CCAProtocol.net.*;
import org.CreadoresProgram.CCAProtocol.data.*;
import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.ChatPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.client.LoginPacket;

Client client = new Client("127.0.0.1", 3984);//igual que Server
client.setConnectionListener(new ConnectionListener(){
    @Override
    public void onConnect(Client c){
        c.sendPacket(new LoginPacket(Platform.ANDROID, (short) 25971, new byte[]{0,0,0,0,0,0}));
    }
    @Override
    public void onDisconnect(Client c){
        System.out.println("Desconectado del servidor");
    }
    @Override
    public void onPacketReceive(DataPacket packet, Client c){
        if(packet instanceof ChatPacket){
            System.out.println("Chat: " + ((ChatPacket) packet).getMsg());
        }
    }
});
client.connect();
```

## Uso en TypeScript

### Servidor

```ts
import { Server, ConnectionListener, ChatPacket, DataPacket, Client } from "CCA-ProtocolLib";

const server = new Server("0.0.0.0", 3984);//ip, port
server.setConnectionListener({
    onConnect(client: Client){
        client.sendPacket(new ChatPacket("Bienvenido!"));
    },
    onDisconnect(client: Client){
        console.log("Se fue " + client.getAddress());
    },
    onPacketReceive(packet: DataPacket, client: Client){
        if(packet instanceof ChatPacket){
            console.log("Chat: " + packet.msg);
        }
    }
});
server.start();
// ...
server.stop();// apagar
```

### Cliente

```ts
import { Client, ConnectionListener, ChatPacket, DataPacket, LoginPacket, Platform } from "CCA-ProtocolLib";

const client = new Client("127.0.0.1", 3984);//igual que Server
client.setConnectionListener({
    onConnect(c: Client){
        c.sendPacket(new LoginPacket(Platform.ANDROID, 25971, new Uint8Array(6)));
    },
    onDisconnect(c: Client){
        console.log("Desconectado del servidor");
    },
    onPacketReceive(packet: DataPacket, c: Client){
        if(packet instanceof ChatPacket){
            console.log("Chat: " + packet.msg);
        }
    }
});
client.connect();
```

El `Client` de TypeScript funciona en Node 22+, Deno, Bun y navegadores (usa el `WebSocket` global). El `Server` tampoco tiene dependencias: usa solo los módulos `node:*` que Node, Deno y Bun implementan. El paquete npm publica un build dual **ESM + CommonJS** (`import` y `require`). `server.start()` devuelve una promesa que resuelve cuando el puerto quedó en escucha: haz `await server.start()` antes de conectar clientes (en Deno es lo esperado; en Node y Bun también es válido).

## Detalles de la conexión

* **Uso doble del Client**: el `Client` que entrega el `Server` en su listener es la conexión de ese cliente remoto; sirve para `sendPacket` y `disconnect`, pero **no puede llamar a `connect()`** (lanza `IllegalStateException` / `Error`) ni tener listener propio. El `Client` creado con `new Client(ip, port)` es para conectarte a un servidor: listener + `connect()`, y puedes enviar y recibir packets.
* **Timeout**: la conexión se cierra si pasan **2 minutos sin recibir datos** (time-out), como indica el protocolo.
* **Heartbeat**: para evitarlo, `Server` y `Client` envían automáticamente un `PingPacket` cada **15 segundos**, como indica el protocolo.
* **TLS (WSS)**: `server.setSslContext(sslContext)` en Java / `server.setTls({key, cert})` en TS para servir `wss://`; `client.setSslContext(...)` / `client.setTls(true)` para conectarse con `wss://`. Los servidores oficiales del juego deben usar WSS.
* **Bloqueo de IPs**: `server.banAddress(ip)` bloquea una IP: se cierran sus conexiones actuales y se rechazan sus nuevas conexiones; `server.unbanAddress(ip)` la desbloquea, `server.isAddressBanned(ip)` la consulta y `server.getBannedAddresses()` lista las bloqueadas. La librería solo ofrece el bloqueo: **la detección de un ataque (DDoS o abuso) la haces tú**, que conoces tu juego, y llamas a `banAddress` cuando lo decides (por ejemplo, `server.banAddress(client.getIp())` desde el listener).
* **Listeners**: se ejecutan en hilos de red (Java) / asíncronamente (TS); sincroniza tu estado si lo compartes.
* **PacketRegistry**: además de los opcodes oficiales, puedes registrar tus propios DataPackets con `PacketRegistry.registerPacket(opcode, direccion, MiPacket.class)`.

## OpCodes oficiales

| OpCode | Packet | Dirección |
| ------ | ------ | --------- |
| 0x01 | Login | Cliente → Servidor |
| 0x02 | Ping | Bidireccional |
| 0x03 | Disconnect | Bidireccional |
| 0x04 | Assets | Servidor → Cliente |
| 0x05 | Level | Servidor → Cliente |
| 0x06 | SetAmbient | Servidor → Cliente |
| 0x07 | SetBackgroundColor | Servidor → Cliente |
| 0x08 | SetBackgroundAsset | Servidor → Cliente |
| 0x09 | SetTime | Servidor → Cliente |
| 0x0A | SetWeather | Servidor → Cliente |
| 0x0B | SetLiquidBlocks | Servidor → Cliente |
| 0x0C | SetVoidBlocks | Servidor → Cliente |
| 0x0D | SetInventory | Servidor → Cliente |
| 0x0E | SetPlayerEntity | Servidor → Cliente |
| 0x0F | SpawnEntity | Servidor → Cliente |
| 0x10 | SetSpawn | Servidor → Cliente |
| 0x11 | Done | Cliente → Servidor |
| 0x12 | SetRubies | Servidor → Cliente |
| 0x13 | SetXP | Servidor → Cliente |
| 0x14 | RemoveEntity | Servidor → Cliente |
| 0x15 | BulkBlockUpdate | Servidor → Cliente |
| 0x16 | BlockUpdate | Servidor → Cliente |
| 0x17 | SetItemByIndex | Servidor → Cliente |
| 0x18 | Interact | Cliente → Servidor |
| 0x19 | SetSpeed | Servidor → Cliente |
| 0x1A | SetHealth | Servidor → Cliente |
| 0x1B | SetGravity | Servidor → Cliente |
| 0x1C | SetPause | Cliente → Servidor |
| 0x1D | Chat | Bidireccional |
| 0x1E | Move | Bidireccional |
| 0x1F | UI | Bidireccional (server.UiPacket para mostrar, client.UiPacket para responder) |
| 0x20 | PlaySound | Servidor → Cliente |
| 0x21 | StopSound | Servidor → Cliente |
| 0x22 | SetItemHand | Bidireccional |


## Compilar y testear

Java (requiere JDK 8+ y Maven):

```bash
cd java
mvn package
```

TypeScript (requiere Node 22+; también funciona en Deno y Bun):

```bash
cd typescript
npm install
npm run build
npm test
```

`npm test` ejecuta la suite de integración sobre el build CommonJS y un check del build ESM. Con Deno o Bun instalados, el check ESM corre igual:

```bash
deno run -A tests/esm-check.mjs  # Deno
bun tests/esm-check.mjs          # Bun
```

GitHub Actions (`.github/workflows/build.yml`) construye el **JAR** y el **paquete npm (`.tgz`)** y ejecuta los tests de ambos en cada push y pull request.

Tests de integración (incluye paridad binaria Java ↔ TypeScript en ambas direcciones):

```bash
# Java:    java -cp ... org.CreadoresProgram.CCAProtocol.net.IntegrationTest self
# TS:      node tests/integration.js self
# Cruzado: server <port> en un lenguaje, client <host> <port> en el otro
```
