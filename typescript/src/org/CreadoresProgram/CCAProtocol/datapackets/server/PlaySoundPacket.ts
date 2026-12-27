import { Vector2 } from "../../data/Vector2";
import { ByteBuf } from "../ByteBuf";
import { DataPacket } from "../DataPacket";

export class PlaySoundPacket implements DataPacket {
    public soundId: number;
    public sound3d: boolean;
    public position: Vector2;

    constructor(soundId: number = 0, sound3d: boolean = false, position: Vector2 = Vector2.ZERO){
        this.soundId = soundId;
        this.sound3d = sound3d;
        this.position = position;
    }

    public write(buffer: ByteBuf): void {
        buffer.writeUnsignedShort(this.soundId);
        buffer.writeBoolean(this.sound3d);
        if(this.sound3d){
            buffer.writeUnsignedShort(this.position.x * 100);
            buffer.writeUnsignedShort(this.position.y * 100);
        }
    }
    public read(buffer: ByteBuf): void {
        this.soundId = buffer.readUnsignedShort();
        this.sound3d = buffer.readBoolean();
        if(this.sound3d){
            this.position = new Vector2();
            this.position.x = buffer.readUnsignedShort() / 100;
            this.position.y = buffer.readUnsignedShort() / 100;
        }
    }
}