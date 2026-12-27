import { DataPacket } from "../DataPacket";
import { ByteBuf } from "../ByteBuf";
import { UIResponse } from "../../data/ui/responses/UIResponse";
import { ModalUIResponse } from "../../data/ui/responses/ModalUIResponse";
import { SimpleUIResponse } from "../../data/ui/responses/SimpleUIResponse";
import { CustomUIResponse } from "../../data/ui/responses/CustomUIResponse";
import { CheckResponse } from "../../data/ui/responses/elements/CheckResponse";
import { InputResponse } from "../../data/ui/responses/elements/InputResponse";

export class UiPacket implements DataPacket {
    public response?: UIResponse;

    constructor(response?: UIResponse) {
        this.response = response;
    }

    public write(buffer: ByteBuf): void {
        if (!this.response) {
            throw new Error("UIResponse cannot be null or undefined when writing UiPacket");
        }

        const responseId = this.response.getResponseId();
        buffer.writeUnsignedByte(responseId);

        switch (responseId) {
            case 0x01: { // Modal
                const mur = this.response as ModalUIResponse;
                buffer.writeBoolean(mur.response);
                break;
            }
            case 0x02: { // Simple
                const sur = this.response as SimpleUIResponse;
                buffer.writeString(sur.buttonText);
                break;
            }
            case 0x03: { // Custom
                const cur = this.response as CustomUIResponse;

                buffer.writeUnsignedByte(cur.checkResponses.length);
                for (const checkr of cur.checkResponses) {
                    buffer.writeUnsignedByte(checkr.options.length);
                    for (const opt of checkr.options) {
                        buffer.writeString(opt);
                    }
                }

                buffer.writeUnsignedByte(cur.inputResponses.length);
                for (const inputr of cur.inputResponses) {
                    buffer.writeString(inputr.text);
                    buffer.writeString(inputr.inputStr);
                }

                buffer.writeString(cur.pressedButton);
                break;
            }
            default:
                throw new Error(`Unknown UIResponse ID: 0x${responseId.toString(16)}`);
        }
    }

    public read(buffer: ByteBuf): void {
        const responseId = buffer.readUnsignedByte();

        switch (responseId) {
            case 0x01: { // Modal
                this.response = new ModalUIResponse(buffer.readBoolean());
                break;
            }
            case 0x02: { // Simple
                this.response = new SimpleUIResponse(buffer.readString());
                break;
            }
            case 0x03: { // Custom
                const cres = new CustomUIResponse();

                const checks = buffer.readUnsignedByte();
                for (let i = 0; i < checks; i++) {
                    const checkr = new CheckResponse();
                    const checkss = buffer.readUnsignedByte();
                    for (let j = 0; j < checkss; j++) {
                        checkr.options.push(buffer.readString());
                    }
                    cres.checkResponses.push(checkr);
                }

                const inputs = buffer.readUnsignedByte();
                for (let i = 0; i < inputs; i++) {
                    cres.inputResponses.push(
                        new InputResponse(buffer.readString(), buffer.readString())
                    );
                }

                cres.pressedButton = buffer.readString();
                this.response = cres;
                break;
            }
            default:
                throw new Error(`Unknown UIResponse ID: 0x${responseId.toString(16)}`);
        }
    }
}