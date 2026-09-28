import mongoose, { Schema, model } from "mongoose";

import { IProsodyLogAttributes } from "./request/IProsodyLogAttributes";

const ProsodyLogSchema: Schema<IProsodyLogAttributes> = new Schema(
    {
        event_type: { type: String },
        room: { type: String },
        jid: { type: String },
        body: { type: Schema.Types.Mixed }
    },
    {
        timestamps: true,
    }
);

export const ProsodyLogModel = model<IProsodyLogAttributes>("prosody_log", ProsodyLogSchema);