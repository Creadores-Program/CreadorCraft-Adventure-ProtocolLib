package org.CreadoresProgram.CCAProtocol.datapackets.server;

import io.netty.buffer.ByteBuf;
import org.CreadoresProgram.CCAProtocol.datapackets.DataPacket;
import org.CreadoresProgram.CCAProtocol.datapackets.BufferUtils;
import org.CreadoresProgram.CCAProtocol.data.ui.*;
import org.CreadoresProgram.CCAProtocol.data.ui.elements.*;
import lombok.Getter;
import lombok.Setter;
import lombok.AllArgsConstructor;
import lombok.NoArgsConstructor;

import java.io.IOException;
import java.util.List;

@Getter
@Setter
@AllArgsConstructor
@NoArgsConstructor
public class UiPacket implements DataPacket {

    private UI ui;

    @Override
    public void write(ByteBuf buffer) throws IOException {
        buffer.writeByte(ui.getUiId());
        BufferUtils.writeString(buffer, ui.getTitle());
        if(ui instanceof ModalUI){
            ModalUI mui = (ModalUI) ui;
            BufferUtils.writeString(buffer, mui.getContent());
            BufferUtils.writeString(buffer, mui.getNegativeButton());
            BufferUtils.writeString(buffer, mui.getPositiveButton());
            return;
        }else if(ui instanceof SimpleUI){
            SimpleUI sui = (SimpleUI) ui;
            BufferUtils.writeString(buffer, sui.getContent());
            List<ElementButton> buttons = sui.getButtons();
            buffer.writeByte(buttons.size());
            for(ElementButton button : buttons){
                buffer.writeShort(button.getAssetImageId());
                BufferUtils.writeString(buffer, button.getContent());
            }
        }else if(ui instanceof CustomUI){
            CustomUI cui = (CustomUI) ui;
            List<Element> elements = cui.getElements();
            buffer.writeByte(elements.size());
            for(Element element : elements){
                int elemId = element.getElementId();
                buffer.writeByte(elemId);
                switch(elemId){
                    case 0x01://Button
                        ElementButton btn = (ElementButton) element;
                        buffer.writeShort(btn.getAssetImageId());
                        BufferUtils.writeString(buffer, btn.getContent());
                        break;
                    case 0x02://Text
                        ElementText txt = (ElementText) element;
                        BufferUtils.writeString(buffer, txt.getText());
                        break;
                    case 0x03://Image
                        ElementImage img = (ElementImage) element;
                        buffer.writeShort(img.getAssetImageId());
                        break;
                    case 0x04://Check
                        ElementCheck check = (ElementCheck) element;
                        boolean singleopt = check.isSingleOption();
                        buffer.writeBoolean(singleopt);
                        buffer.writeByte(check.getOptions().size());
                        for(String str : check.getOptions()){
                            BufferUtils.writeString(buffer, str);
                        }
                        if(singleopt){
                            buffer.writeByte(check.getDefaultOption());
                        }
                        break;
                    case 0x05://Input
                        ElementInput input = (ElementInput) element;
                        BufferUtils.writeString(buffer, input.getText());
                        BufferUtils.writeString(buffer, input.getPlaceholder());
                        BufferUtils.writeString(buffer, input.getDefaultText());
                        break;
                }
            }
        }
    }

    @Override
    public void read(ByteBuf buffer) throws IOException {
        switch(buffer.readUnsignedByte()){
            case 0x01://Modal
                ModalUI mui = new ModalUI();
                mui.setTitle(BufferUtils.readString(buffer));
                mui.setContent(BufferUtils.readString(buffer));
                mui.setNegativeButton(BufferUtils.readString(buffer));
                mui.setPositiveButton(BufferUtils.readString(buffer));
                this.ui = mui;
                break;
            case 0x02://Simple
                SimpleUI sui = new SimpleUI();
                sui.setTitle(BufferUtils.readString(buffer));
                sui.setContent(BufferUtils.readString(buffer));
                int len = buffer.readUnsignedByte();
                for(int index = 0; index < len; index++){
                    ElementButton button = new ElementButton();
                    button.setAssetImageId(buffer.readUnsignedShort());
                    button.setContent(BufferUtils.readString(buffer));
                    sui.addButton(button);
                }
                this.ui = sui;
                break;
            case 0x03://Custom
                CustomUI cui = new CustomUI();
                cui.setTitle(BufferUtils.readString(buffer));
                int lenc = buffer.readUnsignedByte();
                for(int index = 0; index < lenc; index++){
                    int elemId = buffer.readUnsignedByte();
                    switch (elemId) {
                        case 0x01://Button
                            ElementButton btn = new ElementButton(buffer.readUnsignedShort(), BufferUtils.readString(buffer));
                            cui.getElements().add(btn);
                            break;
                        case 0x02://Text
                            ElementText txt = new ElementText(BufferUtils.readString(buffer));
                            cui.getElements().add(txt);
                            break;
                        case 0x03://Image
                            ElementImage img = new ElementImage(buffer.readUnsignedShort());
                            cui.getElements().add(img);
                            break;
                        case 0x04://Check
                            ElementCheck check = new ElementCheck();
                            boolean singleopt = buffer.readBoolean();
                            check.setSingleOption(singleopt);
                            int lenopt = buffer.readUnsignedByte();
                            for(int i = 0; i < lenopt; i++){
                                check.getOptions().add(BufferUtils.readString(buffer));
                            }
                            if(singleopt){
                                check.setDefaultOption(buffer.readUnsignedByte());
                            }
                            cui.getElements().add(check);
                            break;
                        case 0x05://Input
                            ElementInput input = new ElementInput(BufferUtils.readString(buffer), BufferUtils.readString(buffer), BufferUtils.readString(buffer));
                            cui.getElements().add(input);
                            break;
                    }
                }
                this.ui = cui;
        }
    }
}