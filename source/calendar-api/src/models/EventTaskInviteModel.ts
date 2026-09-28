import mongoose, { Schema } from "mongoose";
import { IEventTaskInviteAttributes } from "./request/IEventTaskInviteAttributes";

const EventTaskInviteSchema: Schema<IEventTaskInviteAttributes> = new mongoose.Schema(
  {
    eventTaskId: { type: String, required: true }, // Unique identifier
    companyId: { type: String, default: null },
    siteId: { type: String, default: null },
    contactUuid: { type: String, default: null },
    user_detail: [{
      userId: { type: String, default: null },
      name: { type: String, default: null },
      email: { type: String, default: null },
      type: { type: String, enum: ["USER", "AGENT", "GUEST"], default: "USER", required: true },
      joinStatus: { type: String, enum: ["YES", "NO"], default: "YES", required: true },
      source: { type: String, enum: ["INTERNAL", "EXTERNAL"], default: "INTERNAL", required: true },
    }],
  },
  {
    timestamps: true,
  }
);

export const EventTaskInvite = mongoose.model("event_task_invites", EventTaskInviteSchema);
