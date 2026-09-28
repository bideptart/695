import { model, Schema } from "mongoose";
import { ChatRequestEnum, IChatRequestAttributes } from "./request/IChatRequestAttributes";

const ChatRequestSchema = new Schema<IChatRequestAttributes>({
    from: { type: String, default: null },
    to: { type: String, default: null },
    fromUUID: { type: String, default: null },
    toUUID: { type: String, default: null },
    companyId: { type: String, default: null },
    status: { type: String, enum: ChatRequestEnum, default: ChatRequestEnum.Pending },
    invitedAgencyId: { type: String, default: null },
    invitedByAgencyId: { type: String, default: null },
    users: {
        type: [{
            uuid: { type: String },
            email: { type: String },
            name: { type: String },
            extension: { type: String },
        }], default: []
    },
}, { timestamps: true });

export const ChatRequest = model<IChatRequestAttributes>("chat_request", ChatRequestSchema);
