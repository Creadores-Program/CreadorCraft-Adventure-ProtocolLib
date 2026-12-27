package org.CreadoresProgram.CCAProtocol.net;

import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.bidirectional.PingPacket;

import io.netty.bootstrap.Bootstrap;
import io.netty.buffer.ByteBuf;
import io.netty.channel.Channel;
import io.netty.channel.ChannelFuture;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.ChannelOption;
import io.netty.channel.ChannelPipeline;
import io.netty.channel.EventLoopGroup;
import io.netty.channel.MultiThreadIoEventLoopGroup;
import io.netty.channel.SimpleChannelInboundHandler;
import io.netty.channel.nio.NioIoHandler;
import io.netty.channel.socket.SocketChannel;
import io.netty.channel.socket.nio.NioSocketChannel;
import io.netty.handler.codec.http.EmptyHttpHeaders;
import io.netty.handler.codec.http.FullHttpResponse;
import io.netty.handler.codec.http.HttpClientCodec;
import io.netty.handler.codec.http.HttpObjectAggregator;
import io.netty.handler.codec.http.websocketx.BinaryWebSocketFrame;
import io.netty.handler.codec.http.websocketx.CloseWebSocketFrame;
import io.netty.handler.codec.http.websocketx.WebSocketClientHandshaker;
import io.netty.handler.codec.http.websocketx.WebSocketClientHandshakerFactory;
import io.netty.handler.codec.http.websocketx.WebSocketFrameAggregator;
import io.netty.handler.codec.http.websocketx.WebSocketVersion;
import io.netty.handler.ssl.SslContext;
import io.netty.handler.timeout.IdleStateEvent;
import io.netty.handler.timeout.IdleStateHandler;
import io.netty.util.concurrent.DefaultThreadFactory;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.util.concurrent.TimeUnit;

/**
 * Cliente del protocolo CreadorCraft Adventure sobre WebSocket (el transporte oficial
 * del protocolo; opcionalmente WSS con {@link #setSslContext(SslContext)}).
 * <p>
 * Uso doble de la clase:
 * <ul>
 *   <li><b>Crear un cliente:</b> {@code Client client = new Client("ip", 6432);},
 *       luego {@code client.setConnectionListener(listener);} y por último
 *       {@code client.connect();}. Podrá enviar y recibir DataPackets del servidor.</li>
 *   <li><b>Manejar un cliente desde el servidor:</b> el {@link Server} entrega
 *       instancias ya conectadas en su listener (onConnect / onPacketReceive). Esas
 *       instancias no pueden llamar a {@code connect()} ni tener listener propio:
 *       sirven para {@link #sendPacket(DataPacket)} y {@link #disconnect()}.</li>
 * </ul>
 * La conexión se cierra automáticamente si pasan {@link #READ_TIMEOUT_SECONDS} (2 minutos)
 * sin recibir datos. Para evitarlo, ambos extremos envían un {@link PingPacket} como
 * heartbeat cada {@link #HEARTBEAT_SECONDS} (15 segundos), como indica el protocolo.
 */
public class Client{
    /** Timeout de lectura por defecto: 2 minutos sin recibir datos. */
    public static final int READ_TIMEOUT_SECONDS = 120;
    /** Intervalo del heartbeat (PingDatapacket) por defecto: 15 segundos. */
    public static final int HEARTBEAT_SECONDS = 15;

    private final String ip;
    private final int port;
    private final int timeoutSeconds;
    private final int heartbeatSeconds;
    private final Server server;

    private volatile ConnectionListener listener;
    private SslContext sslContext;

    private EventLoopGroup group;
    private volatile Channel channel;
    private volatile boolean connectStarted;
    private volatile boolean connected;
    private volatile boolean disconnectFired;
    private volatile io.netty.util.concurrent.ScheduledFuture<?> heartbeatTask;

    /**
     * Crea un cliente hacia {@code ip:port} (igual que {@code Server}).
     * Después asígnale un listener con {@link #setConnectionListener(ConnectionListener)}
     * y conéctalo con {@link #connect()}.
     */
    public Client(String ip, int port){
        this(ip, port, READ_TIMEOUT_SECONDS, HEARTBEAT_SECONDS);
    }

    Client(String ip, int port, int timeoutSeconds, int heartbeatSeconds){
        if(ip == null || ip.isEmpty()){
            throw new IllegalArgumentException("Ip cannot be null or empty");
        }
        checkPort(port);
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
        this.server = null;
    }

    /** Constructor interno: envuelve la conexión de un cliente conectado al servidor. */
    Client(Server server, Channel channel){
        this.server = server;
        InetSocketAddress remote = (InetSocketAddress) channel.remoteAddress();
        this.ip = remote == null || remote.getAddress() == null ? "unknown" : remote.getAddress().getHostAddress();
        this.port = remote == null ? -1 : remote.getPort();
        this.timeoutSeconds = server.timeoutSeconds;
        this.heartbeatSeconds = server.heartbeatSeconds;
        this.channel = channel;
        this.connected = true;
    }

    /** Asigna el listener de conexión, desconexión y recepción de DataPackets del servidor. */
    public void setConnectionListener(ConnectionListener listener){
        if(server != null){
            throw new IllegalStateException("This Client belongs to a Server connection and cannot have its own listener; use the Server listener instead.");
        }
        this.listener = listener;
    }

    /** Habilita TLS (wss://) con el {@link SslContext} dado; llamar antes de {@link #connect()}. */
    public void setSslContext(SslContext sslContext){
        this.sslContext = sslContext;
    }

    /** Conecta al servidor de forma asíncrona: al establecerse la conexión se llama a {@code onConnect}. */
    public void connect(){
        if(server != null){
            throw new IllegalStateException("This Client instance belongs to a Server connection and cannot be connected.");
        }
        if(connectStarted){
            throw new IllegalStateException("connect() can only be called once per Client instance.");
        }
        connectStarted = true;
        URI uri = URI.create((sslContext != null ? "wss" : "ws") + "://" + ip + ":" + port + "/");
        WebSocketClientHandshaker handshaker = WebSocketClientHandshakerFactory.newHandshaker(
            uri, WebSocketVersion.V13, null, false, EmptyHttpHeaders.INSTANCE, 65536);
        group = new MultiThreadIoEventLoopGroup(new DefaultThreadFactory("CCA-Client", true), NioIoHandler.newFactory());
        Bootstrap bootstrap = new Bootstrap()
            .group(group)
            .channel(NioSocketChannel.class)
            .option(ChannelOption.CONNECT_TIMEOUT_MILLIS, 10000)
            .handler(new ClientInitializer(handshaker));
        ChannelFuture future = bootstrap.connect(ip, port);
        future.addListener((ChannelFuture f) -> {
            if(!f.isSuccess()){
                fireDisconnect();
                group.shutdownGracefully(0, 1000, TimeUnit.MILLISECONDS);
            }else{
                f.channel().closeFuture().addListener(closeFuture -> group.shutdownGracefully(0, 1000, TimeUnit.MILLISECONDS));
            }
        });
    }

    /** Cierra la conexión de forma elegante. */
    public void disconnect(){
        Channel ch = channel;
        if(ch == null || !ch.isActive()){
            return;
        }
        ch.writeAndFlush(new CloseWebSocketFrame()).addListener(future -> ch.close());
    }

    /** Envía un DataPacket al otro extremo. */
    public void sendPacket(DataPacket packet){
        Channel ch = channel;
        if(!isConnected() || ch == null){
            throw new IllegalStateException("Client is not connected");
        }
        ByteBuf payload;
        try{
            payload = PacketRegistry.encode(packet);
        }catch(IOException e){
            throw new UncheckedIOException("Failed to encode packet " + packet.getClass().getName(), e);
        }
        ch.writeAndFlush(new BinaryWebSocketFrame(payload));
    }

    public boolean isConnected(){
        Channel ch = channel;
        return connected && ch != null && ch.isActive();
    }

    public String getIp(){
        return ip;
    }

    public int getPort(){
        return port;
    }

    public String getAddress(){
        return ip + ":" + port;
    }

    private final class ClientInitializer extends ChannelInitializer<SocketChannel>{
        private final WebSocketClientHandshaker handshaker;

        ClientInitializer(WebSocketClientHandshaker handshaker){
            this.handshaker = handshaker;
        }

        @Override
        protected void initChannel(SocketChannel ch){
            ChannelPipeline pipeline = ch.pipeline();
            if(sslContext != null){
                pipeline.addLast(sslContext.newHandler(ch.alloc(), ip, port));
            }
            pipeline.addLast(new HttpClientCodec());
            pipeline.addLast(new HttpObjectAggregator(65536));
            pipeline.addLast(new WebSocketFrameAggregator(64 * 1024 * 1024));
            pipeline.addLast(new IdleStateHandler(timeoutSeconds, 0, 0));
            pipeline.addLast(new ClientHandler(handshaker));
        }
    }

    private final class ClientHandler extends SimpleChannelInboundHandler<Object>{
        private final WebSocketClientHandshaker handshaker;

        ClientHandler(WebSocketClientHandshaker handshaker){
            this.handshaker = handshaker;
        }

        @Override
        public void channelActive(ChannelHandlerContext ctx){
            handshaker.handshake(ctx.channel());
        }

        @Override
        protected void channelRead0(ChannelHandlerContext ctx, Object msg) throws Exception{
            Channel ch = ctx.channel();
            if(!handshaker.isHandshakeComplete()){
                handshaker.finishHandshake(ch, (FullHttpResponse) msg);
                connected = true;
                channel = ch;
                startHeartbeat();
                fireConnect();
                return;
            }
            if(msg instanceof BinaryWebSocketFrame){
                BinaryWebSocketFrame frame = (BinaryWebSocketFrame) msg;
                DataPacket packet = PacketRegistry.decode(frame.content(), false);
                firePacketReceive(packet);
                return;
            }
            if(msg instanceof CloseWebSocketFrame){
                ch.close();
            }
        }

        @Override
        public void userEventTriggered(ChannelHandlerContext ctx, Object evt) throws Exception{
            if(evt instanceof IdleStateEvent){
                // 2 minutos sin recibir datos: expira la conexión por time-out
                ctx.close();
            }else{
                super.userEventTriggered(ctx, evt);
            }
        }

        @Override
        public void channelInactive(ChannelHandlerContext ctx){
            fireDisconnect();
        }

        @Override
        public void exceptionCaught(ChannelHandlerContext ctx, Throwable cause){
            ctx.close();
        }
    }

    private void startHeartbeat(){
        stopHeartbeat();
        if(heartbeatSeconds <= 0){
            return;
        }
        heartbeatTask = channel.eventLoop().scheduleAtFixedRate(() -> {
            try{
                if(isConnected()){
                    sendPacket(new PingPacket());
                }
            }catch(Exception ignored){
            }
        }, heartbeatSeconds, heartbeatSeconds, TimeUnit.SECONDS);
    }

    private void stopHeartbeat(){
        io.netty.util.concurrent.ScheduledFuture<?> task = heartbeatTask;
        if(task != null){
            task.cancel(false);
            heartbeatTask = null;
        }
    }

    void markDisconnected(){
        connected = false;
    }

    void fireConnect(){
        ConnectionListener l = listener;
        if(l != null){
            l.onConnect(this);
        }
    }

    void fireDisconnect(){
        if(!disconnectFired){
            disconnectFired = true;
            connected = false;
            stopHeartbeat();
            ConnectionListener l = listener;
            if(l != null){
                l.onDisconnect(this);
            }
        }
    }

    void firePacketReceive(DataPacket packet){
        ConnectionListener l = listener;
        if(l != null){
            l.onPacketReceive(packet, this);
        }
    }

    private static void checkPort(int port){
        if(port < 0 || port > 65535){
            throw new IllegalArgumentException("Port must be between 0 and 65535. Received: " + port);
        }
    }
}
