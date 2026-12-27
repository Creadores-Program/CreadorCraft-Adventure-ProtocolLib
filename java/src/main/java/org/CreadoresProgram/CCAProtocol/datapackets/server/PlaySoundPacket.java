package org.CreadoresProgram.CCAProtocol.datapackets.server;

import io.netty.buffer.ByteBuf;

import org.CreadoresProgram.CCAProtocol.data.Vector2;
import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import lombok.Getter;
import lombok.Setter;
import lombok.AllArgsConstructor;
import lombok.NoArgsConstructor;

import java.io.IOException;

@Getter
@Setter
@AllArgsConstructor
@NoArgsConstructor
public class PlaySoundPacket implements DataPacket {
    private int soundId;
    private boolean sound3d;
    private Vector2 position;

    @Override
    public void write(ByteBuf buffer) throws IOException {
        buffer.writeShort(soundId);
        buffer.writeBoolean(sound3d);
        if(sound3d){
            buffer.writeShort((int) (position.x * 100));
            buffer.writeShort((int) (position.y * 100));
        }
    }

    @Override
    public void read(ByteBuf buffer) throws IOException {
        this.soundId = buffer.readUnsignedShort();
        this.sound3d = buffer.readBoolean();
        if(this.sound3d){
            this.position = new Vector2();
            this.position.x = (float) buffer.readUnsignedShort() / 100.0f;
            this.position.y = (float) buffer.readUnsignedShort() / 100.0f;
        }
    }
}