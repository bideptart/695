import mongoose, { Schema } from "mongoose";
import { IEventTaskAttributes, INoteEntry, } from "./request/IEventTaskAttributes";
const NoteEntrySchema = new Schema<INoteEntry>({
    note: { type: String, required: true },
    name: { type: String, required: true },
    extension: { type: String, required: true },
    user_uuid: { type: String, required: true },
    status: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
});

const EventTaskSchema: Schema<IEventTaskAttributes> = new mongoose.Schema(
    {
        companyId: { type: String, default: null },
        client_uuid: { type: String, default: null },
        recurring_task_uuid: {type: Schema.Types.ObjectId,default: null},
        siteId: { type: String, default: null },
        createdById: { type: String, default: null },
        name: { type: String, default: null },
        startTime: { type: Date, default: null },
        startTimeLocal: { type: String, default: null },
        endTime: { type: Date, default: null },
        timeRange: { type: Number, default: null },
        description: { type: String, default: null },
        category: { type: String, enum: ["EVENT", "TASK"], default: "EVENT" },
        schedule_type: { type: String, enum: ["ONE_TIME", "RECURRING"], default: "ONE_TIME" },
        source: { type: String, enum: ["CONTACT", "LEAD", "DIALER", "DEPARTMENT", "QUEUE", "CALENDAR", "APPOINTMENT", "CALLBACK"], default: "CONTACT" },
        mode: { type: String, enum: ["CHAT", "CALL", "CALENDAR", "VIDEO", "AI"], default: "CHAT" },
        callerId: { type: String, default: null },
        didNumber: { type: String, default: null },
        sipCallId: { type: String, default: null },
        contactId: { type: String, default: null },
        reminder: { type: Boolean, default: true },
        assignTo: { type: [Object], default: [] },
        timezone: { type: String, default: null },
        duration: { type: Number, default: null },
        referenceId: { type: String, default: null },
        referenceType: { type: String, enum: ["MEETING"], default: null},
        reminderStatus: { type: String, enum: ["PENDING", "SENT",], default: "PENDING" },
        status: { type: String, enum: ["PENDING", "COMPLETED","NEW","IN_PROGRESS"], default: "NEW" },
        reminderMode: { type: [String], default: [] },
        details: { type: Object, default: {} },
        filename: { type: String, default: null },
        notes: {
            type: [NoteEntrySchema],
            default: [],
        },
        googleEventId: { type: String, default: null },
        outlookEventId: { type: String, default: null }
    },
    {
        timestamps: true,
    }
);

export const EventTask = mongoose.model("event_tasks", EventTaskSchema);
