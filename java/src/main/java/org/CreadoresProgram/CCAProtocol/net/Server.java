package org.CreadoresProgram.CCAProtocol.net;

import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.PingPacket;

import io.netty.bootstrap.ServerBootstrap;
import io.netty.channel.Channel;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.ChannelPipeline;
import io.netty.channel.EventLoopGroup;
import io.netty.channel.MultiThreadIoEventLoopGroup;
import io.netty.channel.SimpleChannelInboundHandler;
import io.netty.channel.nio.NioIoHandler;
import io.netty.channel.socket.SocketChannel;
import io.netty.channel.socket.nio.NioServerSocketChannel;
import io.netty.handler.codec.http.HttpObjectAggregator;
import io.netty.handler.codec.http.HttpServerCodec;
import io.netty.handler.codec.http.websocketx.BinaryWebSocketFrame;
import io.netty.handler.codec.http.websocketx.WebSocketFrameAggregator;
import io.netty.handler.codec.http.websocketx.WebSocketServerProtocolHandler;
import io.netty.handler.ssl.SslContext;
import io.netty.handler.timeout.IdleStateEvent;
import io.netty.handler.timeout.IdleStateHandler;
import io.netty.util.concurrent.DefaultThreadFactory;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Servidor del protocolo CreadorCraft Adventure sobre WebSocket (el transporte oficial
 * del protocolo; opcionalmente WSS con {@link #setSslContext(SslContext)}).
 * <pre>{@code
 * Server server = new Server("0.0.0.0", 3984);
 * server.setConnectionListener(new ConnectionListener(){
 *     public void onConnect(Client client){ ... }
 *     public void onDisconnect(Client client){ ... }
 *     public void onPacketReceive(DataPacket packet, Client client){ ... }
 * });
 * server.start();
 * }</pre>
 * Cada cliente conectado se entrega como un {@link Client} (sin forma de llamar a
 * {@code connect()}): sirve para {@code sendPacket} y {@code disconnect}.
 * Las conexiones sin recibir datos durante {@link #READ_TIMEOUT_SECONDS} (2 minutos)
 * se cierran por time-out; para evitarlo el servidor envía un {@link PingPacket}
 * como heartbeat cada {@link #HEARTBEAT_SECONDS} (15 segundos), como indica el protocolo.
 * <p>
 * Bloqueo de IPs: el servidor puede {@link #banAddress(String) banAddress} una IP
 * (por ejemplo si detectas un ataque o un abuso desde tu propio listener) y esa IP
 * queda rechazada. La librería solo ofrece el bloqueo; la detección de ataques te
 * corresponde a ti, que conoces tu juego.
 */
public class Server{
    /** Timeout de lectura por defecto: 2 minutos sin recibir datos. */
    public static final int READ_TIMEOUT_SECONDS = 120;
    /** Intervalo del heartbeat (PingDatapacket) por defecto: 15 segundos. */
    public static final int HEARTBEAT_SECONDS = 15;

    private final String ip;
    private volatile int port;
    final int timeoutSeconds;
    final int heartbeatSeconds;

    private volatile ConnectionListener listener;
    private SslContext sslContext;
    private volatile boolean running;
    private EventLoopGroup bossGroup;
    private EventLoopGroup workerGroup;
    private Channel serverChannel;
    private ScheduledExecutorService heartbeatExecutor;
    private final Set<Client> clients = ConcurrentHashMap.newKeySet();
    private final Set<String> bannedAddresses = ConcurrentHashMap.newKeySet();

    /** Crea un servidor en {@code ip:port}. Asígnale un listener y enciéndelo con {@link #start()}. */
    public Server(String ip, int port){
        this(ip, port, READ_TIMEOUT_SECONDS, HEARTBEAT_SECONDS);
    }

    Server(String ip, int port, int timeoutSeconds, int heartbeatSeconds){
        if(ip == null || ip.isEmpty()){
            throw new IllegalArgumentException("Ip cannot be null or empty");
        }
        if(port < 0 || port > 65535){
            throw new IllegalArgumentException("Port must be between 0 and 65535. Received: " + port);
        }
        if(timeoutSeconds <= 0){
            throw new IllegalArgumentException("Timeout must be greater than 0. Received: " + timeoutSeconds);
        }
        if(heartbeatSeconds < 0){
            throw new IllegalArgumentException("Heartbeat cannot be less than 0. Received: " + heartbeatSeconds);
        }
        this.ip = ip;
        this.port = port;
        this.timeoutSeconds = timeoutSeconds;
        this.heartbeatSeconds = heartbeatSeconds;
    }

    /** Asigna el listener de conexión, desconexión y recepción de DataPackets de los clientes. */
    public void setConnectionListener(ConnectionListener listener){
        this.listener = listener;
    }

    /** Habilita TLS (wss://) con el {@link SslContext} dado; llamar antes de {@link #start()}. */
    public void setSslContext(SslContext sslContext){
        this.sslContext = sslContext;
    }

    /** Enciende el servidor y empieza a aceptar conexiones. */
    public void start() throws IOException{
        if(running){
            throw new IllegalStateException("Server is already running");
        }
        bossGroup = new MultiThreadIoEventLoopGroup(new DefaultThreadFactory("CCA-Boss", true), NioIoHandler.newFactory());
        workerGroup = new MultiThreadIoEventLoopGroup(new DefaultThreadFactory("CCA-Worker", true), NioIoHandler.newFactory());
        ServerBootstrap bootstrap = new ServerBootstrap()
            .group(bossGroup, workerGroup)
            .channel(NioServerSocketChannel.class)
            .childHandler(new ServerInitializer());
        try{
            serverChannel = bootstrap.bind(ip, port).sync().channel();
        }catch(InterruptedException e){
            Thread.currentThread().interrupt();
            throw new IOException("Interrupted while starting the server", e);
        }catch(Exception e){
            bossGroup.shutdownGracefully(0, 1000, TimeUnit.MILLISECONDS);
            workerGroup.shutdownGracefully(0, 1000, TimeUnit.MILLISECONDS);
            throw new IOException("Failed to start the server on " + ip + ":" + port, e);
        }
        if(port == 0){
            port = ((InetSocketAddress) serverChannel.localAddress()).getPort();
        }
        running = true;
        if(heartbeatSeconds > 0){
            heartbeatExecutor = Executors.newSingleThreadScheduledExecutor(r -> {
                Thread thread = new Thread(r, "CCA-Heartbeat");
                thread.setDaemon(true);
                return thread;
            });
            heartbeatExecutor.scheduleAtFixedRate(this::sendHeartbeats, heartbeatSeconds, heartbeatSeconds, TimeUnit.SECONDS);
        }
    }

    /** Apaga el servidor: desconecta todos los clientes (se llama onDisconnect en cada uno). */
    public void stop(){
        if(!running){
            return;
        }
        running = false;
        if(heartbeatExecutor != null){
            heartbeatExecutor.shutdownNow();
            heartbeatExecutor = null;
        }
        for(Client client : clients){
            client.disconnect();
        }
        clients.clear();
        if(serverChannel != null){
            serverChannel.close();
            serverChannel = null;
        }
        if(bossGroup != null){
            bossGroup.shutdownGracefully(0, 1000, TimeUnit.MILLISECONDS);
            bossGroup = null;
        }
        if(workerGroup != null){
            workerGroup.shutdownGracefully(0, 1000, TimeUnit.MILLISECONDS);
            workerGroup = null;
        }
    }

    public boolean isRunning(){
        return running;
    }

    /** Clientes conectados en este momento. */
    public Set<Client> getClients(){
        return Collections.unmodifiableSet(clients);
    }

    /**
     * Bloquea una IP: se cierran sus conexiones actuales y se rechazan sus nuevas
     * conexiones hasta que se desbloquee. Útil, por ejemplo, si desde tu listener
     * detectas un ataque (DDoS o abuso) desde una IP: la detección es tuya, el
     * bloqueo lo hace la librería.
     * <p>
     * La IP es la cadena que devuelve {@link Client#getIp()} (dirección del host,
     * p. ej. {@code 192.0.2.1}).
     */
    public void banAddress(String ip){
        checkIp(ip);
        bannedAddresses.add(ip);
        for(Client client : clients){
            if(ip.equals(client.getIp())){
                client.disconnect();
            }
        }
    }

    /** Desbloquea una IP bloqueada: podrá volver a conectarse. */
    public void unbanAddress(String ip){
        checkIp(ip);
        bannedAddresses.remove(ip);
    }

    /** ¿Está la IP bloqueada con {@link #banAddress(String)}? */
    public boolean isAddressBanned(String ip){
        return ip != null && bannedAddresses.contains(ip);
    }

    /** IPs bloqueadas en este momento. */
    public Set<String> getBannedAddresses(){
        return Collections.unmodifiableSet(bannedAddresses);
    }

    private static void checkIp(String ip){
        if(ip == null || ip.isEmpty()){
            throw new IllegalArgumentException("Ip cannot be null or empty");
        }
    }

    public String getIp(){
        return ip;
    }

    /** Puerto real en escucha (útil si se construyó con puerto 0 para elegir uno libre). */
    public int getPort(){
        return port;
    }

    private void sendHeartbeats(){
        for(Client client : clients){
            if(client.isConnected()){
                try{
                    client.sendPacket(new PingPacket());
                }catch(RuntimeException ignored){
                }
            }
        }
    }

    private boolean isRemoteAddressBanned(SocketChannel ch){
        if(bannedAddresses.isEmpty()){
            return false;
        }
        InetSocketAddress remote = (InetSocketAddress) ch.remoteAddress();
        if(remote == null || remote.getAddress() == null){
            return false;
        }
        return bannedAddresses.contains(remote.getAddress().getHostAddress());
    }

    private final class ServerInitializer extends ChannelInitializer<SocketChannel>{
        @Override
        protected void initChannel(SocketChannel ch){
            if(isRemoteAddressBanned(ch)){
                // IP bloqueada: se rechaza la conexión antes de procesar nada
                ch.close();
                return;
            }
            ChannelPipeline pipeline = ch.pipeline();
            if(sslContext != null){
                pipeline.addLast(sslContext.newHandler(ch.alloc()));
            }
            pipeline.addLast(new HttpServerCodec());
            pipeline.addLast(new HttpObjectAggregator(65536));
            pipeline.addLast(new WebSocketServerProtocolHandler("/"));
            pipeline.addLast(new WebSocketFrameAggregator(64 * 1024 * 1024));
            pipeline.addLast(new IdleStateHandler(timeoutSeconds, 0, 0));
            pipeline.addLast(new ServerHandler());
        }
    }

    private final class ServerHandler extends SimpleChannelInboundHandler<Object>{
        private Client client;

        @Override
        public void userEventTriggered(ChannelHandlerContext ctx, Object evt) throws Exception{
            if(evt instanceof WebSocketServerProtocolHandler.HandshakeComplete){
                client = new Client(Server.this, ctx.channel());
                clients.add(client);
                ConnectionListener l = listener;
                if(l != null){
                    l.onConnect(client);
                }
            }else if(evt instanceof IdleStateEvent){
                // 2 minutos sin recibir datos: expira la conexión por time-out
                ctx.close();
            }else{
                super.userEventTriggered(ctx, evt);
            }
        }

        @Override
        protected void channelRead0(ChannelHandlerContext ctx, Object msg) throws Exception{
            if(client == null || !(msg instanceof BinaryWebSocketFrame)){
                return;
            }
            BinaryWebSocketFrame frame = (BinaryWebSocketFrame) msg;
            DataPacket packet = PacketRegistry.decode(frame.content(), true);
            ConnectionListener l = listener;
            if(l != null){
                l.onPacketReceive(packet, client);
            }
        }

        @Override
        public void channelInactive(ChannelHandlerContext ctx){
            if(client != null){
                client.markDisconnected();
                clients.remove(client);
                ConnectionListener l = listener;
                if(l != null){
                    l.onDisconnect(client);
                }
            }
        }

        @Override
        public void exceptionCaught(ChannelHandlerContext ctx, Throwable cause){
            ctx.close();
        }
    }
}
