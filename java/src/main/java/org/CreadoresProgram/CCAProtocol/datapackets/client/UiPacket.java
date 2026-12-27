package org.CreadoresProgram.CCAProtocol.datapackets.client;

import org.CreadoresProgram.CCAProtocol.data.ui.responses.*;
import org.CreadoresProgram.CCAProtocol.data.ui.responses.elements.*;
import org.CreadoresProgram.CCAProtocol.datapackets.BufferUtils;
import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import io.netty.buffer.ByteBuf;
import java.io.IOException;

import lombok.Getter;
import lombok.Setter;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;

@Setter
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class UiPacket implements DataPacket {
    
    private UIResponse response;

    @Override
    public void write(ByteBuf buffer) throws IOException{
        buffer.writeByte(this.response.getResponseId());
        switch (this.response.getResponseId()) {
            case 0x01://Modal
                ModalUIResponse mur = (ModalUIResponse) this.response;
                buffer.writeBoolean(mur.isResponse());
                break;
            case 0x02://Simple
                SimpleUIResponse sur = (SimpleUIResponse) this.response;
                BufferUtils.writeString(buffer, sur.getButtonText());
                break;
            case 0x03://Custom
                CustomUIResponse cur = (CustomUIResponse) this.response;
                buffer.writeByte(cur.getCheckResponses().size());
                for(CheckResponse checkr : cur.getCheckResponses()){
                    buffer.writeByte(checkr.getOptions().size());
                    for(String checksu : checkr.getOptions()){
                        BufferUtils.writeString(buffer, checksu);
                    }
                }
                buffer.writeByte(cur.getInputResponses().size());
                for(InputResponse inputr : cur.getInputResponses()){
                    BufferUtils.writeString(buffer, inputr.getText());
                    BufferUtils.writeString(buffer, inputr.getInputStr());
                }
                BufferUtils.writeString(buffer, cur.getPressedButton());
                break;
        }
    }
    @Override
    public void read(ByteBuf buffer) throws IOException{
        switch (buffer.readUnsignedByte()) {
            case 0x01://Modal
                this.response = new ModalUIResponse(buffer.readBoolean());
                break;
            case 0x02://Simple
                this.response = new SimpleUIResponse(BufferUtils.readString(buffer));
                break;
            case 0x03://Custom
                CustomUIResponse cres = new CustomUIResponse();
                int checks = buffer.readUnsignedByte();
                for(int check = 0; check < checks; check++){
                    CheckResponse checkr = new CheckResponse();
                    int checkss = buffer.readUnsignedByte();
                    for(int checksu = 0; checksu < checkss; checksu++){
                        checkr.getOptions().add(BufferUtils.readString(buffer));
                    }
                    cres.getCheckResponses().add(checkr);
                }
                int inputs = buffer.readUnsignedByte();
                for(int input = 0; input < inputs; input++){
                    cres.getInputResponses().add(new InputResponse(BufferUtils.readString(buffer), BufferUtils.readString(buffer)));
                }
                cres.setPressedButton(BufferUtils.readString(buffer));
                this.response = cres;
                break;
        }
    }
}