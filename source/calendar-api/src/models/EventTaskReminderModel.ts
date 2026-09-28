import mongoose, { Schema } from "mongoose";
import { IEventTaskReminderAttributes } from "./request/IEventTaskReminderAttributes";

const EventTaskReminderSchema: Schema<IEventTaskReminderAttributes> = new mongoose.Schema(
  {
    eventTaskId: { type: Schema.Types.ObjectId, ref: "event_tasks", required: true },
    userUuid: { type: String, default: null },
  },
  {
    timestamps: true,
  }
);

export const EventTaskReminder = mongoose.model("event_task_reminders", EventTaskReminderSchema);
