import { DataPacket } from "../DataPacket";
import { ByteBuf } from "../ByteBuf";
import { UI } from "../../data/ui/UI";
import { ModalUI } from "../../data/ui/ModalUI";
import { SimpleUI } from "../../data/ui/SimpleUI";
import { CustomUI } from "../../data/ui/CustomUI";
import { ElementButton } from "../../data/ui/elements/ElementButton";
import { ElementText } from "../../data/ui/elements/ElementText";
import { ElementImage } from "../../data/ui/elements/ElementImage";
import { ElementCheck } from "../../data/ui/elements/ElementCheck";
import { ElementInput } from "../../data/ui/elements/ElementInput";

export class UiPacket implements DataPacket {
    public ui?: UI;

    constructor(ui?: UI) {
        this.ui = ui;
    }

    public write(buffer: ByteBuf): void {
        if (!this.ui) {
            throw new Error("UI cannot be null or undefined when writing UiPacket");
        }

        const uiId = this.ui.getUiId();
        buffer.writeUnsignedByte(uiId);
        buffer.writeString(this.ui.title);

        if (this.ui instanceof ModalUI) {
            buffer.writeString(this.ui.content);
            buffer.writeString(this.ui.negativeButton);
            buffer.writeString(this.ui.positiveButton);
            return;
        }

        if (this.ui instanceof SimpleUI) {
            buffer.writeString(this.ui.content);
            const buttons = this.ui.buttons;
            buffer.writeUnsignedByte(buttons.length);

            for (const button of buttons) {
                buffer.writeUnsignedShort(button.assetImageId);
                buffer.writeString(button.content);
            }
            return;
        }

        if (this.ui instanceof CustomUI) {
            const elements = this.ui.elements;
            buffer.writeUnsignedByte(elements.length);

            for (const element of elements) {
                const elemId = element.getElementId();
                buffer.writeUnsignedByte(elemId);

                switch (elemId) {
                    case 0x01: { // Button
                        const btn = element as ElementButton;
                        buffer.writeUnsignedShort(btn.assetImageId);
                        buffer.writeString(btn.content);
                        break;
                    }
                    case 0x02: { // Text
                        const txt = element as ElementText;
                        buffer.writeString(txt.text);
                        break;
                    }
                    case 0x03: { // Image
                        const img = element as ElementImage;
                        buffer.writeUnsignedShort(img.assetImageId);
                        break;
                    }
                    case 0x04: { // Check
                        const check = element as ElementCheck;
                        const singleOpt = check.singleOption;
                        buffer.writeBoolean(singleOpt);
                        buffer.writeUnsignedByte(check.options.length);

                        for (const opt of check.options) {
                            buffer.writeString(opt);
                        }

                        if (singleOpt) {
                            buffer.writeUnsignedByte(check.defaultOption);
                        }
                        break;
                    }
                    case 0x05: { // Input
                        const input = element as ElementInput;
                        buffer.writeString(input.text);
                        buffer.writeString(input.placeholder);
                        buffer.writeString(input.defaultText);
                        break;
                    }
                }
            }
        }
    }

    public read(buffer: ByteBuf): void {
        const uiId = buffer.readUnsignedByte();

        switch (uiId) {
            case 0x01: { // Modal
                const mui = new ModalUI();
                mui.title = buffer.readString();
                mui.content = buffer.readString();
                mui.negativeButton = buffer.readString();
                mui.positiveButton = buffer.readString();
                this.ui = mui;
                break;
            }
            case 0x02: { // Simple
                const sui = new SimpleUI();
                sui.title = buffer.readString();
                sui.content = buffer.readString();

                const len = buffer.readUnsignedByte();
                for (let i = 0; i < len; i++) {
                    const button = new ElementButton();
                    button.assetImageId = buffer.readUnsignedShort();
                    button.content = buffer.readString();
                    sui.addButton(button);
                }
                this.ui = sui;
                break;
            }
            case 0x03: { // Custom
                const cui = new CustomUI();
                cui.title = buffer.readString();

                const lenC = buffer.readUnsignedByte();
                for (let i = 0; i < lenC; i++) {
                    const elemId = buffer.readUnsignedByte();

                    switch (elemId) {
                        case 0x01: { // Button
                            const btn = new ElementButton(
                                buffer.readUnsignedShort(),
                                buffer.readString()
                            );
                            cui.addElement(btn);
                            break;
                        }
                        case 0x02: { // Text
                            const txt = new ElementText(buffer.readString());
                            cui.addElement(txt);
                            break;
                        }
                        case 0x03: { // Image
                            const img = new ElementImage(buffer.readUnsignedShort());
                            cui.addElement(img);
                            break;
                        }
                        case 0x04: { // Check
                            const check = new ElementCheck();
                            const singleOpt = buffer.readBoolean();
                            check.singleOption = singleOpt;

                            const lenOpt = buffer.readUnsignedByte();
                            for (let j = 0; j < lenOpt; j++) {
                                check.options.push(buffer.readString());
                            }

                            if (singleOpt) {
                                check.defaultOption = buffer.readUnsignedByte();
                            }
                            cui.addElement(check);
                            break;
                        }
                        case 0x05: { // Input
                            const input = new ElementInput(
                                buffer.readString(),
                                buffer.readString(),
                                buffer.readString()
                            );
                            cui.addElement(input);
                            break;
                        }
                    }
                }
                this.ui = cui;
                break;
            }
            default:
                throw new Error(`Unknown UI ID: 0x${uiId.toString(16)}`);
        }
    }
}