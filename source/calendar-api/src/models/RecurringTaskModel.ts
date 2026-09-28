import mongoose, { Schema } from "mongoose";
import { IRecurringTask } from "./request/IRecurringTaskAttributes";
export enum RecurrenceFrequency {
  DAILY = "DAILY",
  WEEKLY = "WEEKLY",
  MONTHLY = "MONTHLY",
  CUSTOM = "CUSTOM",
}

const RecurringTaskSchema = new Schema<IRecurringTask>(
  {
    company_uuid: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "Company",
      index: true,
    },

    client_uuid: {
      type: Schema.Types.ObjectId,
      default: null,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    details: {
      type: String,
      default: null,
      trim: true,
    },

    assignTo: { type: [Object], default: [] },
    filename: { type: String, default: null },

    schedule_type: {
      type: String,
      enum: ["ONE_TIME", "RECURRING"],
      default: "RECURRING",
    },

    frequency: {
      type: String,
      enum: Object.values(RecurrenceFrequency),
      required: true,
    },

    start_at: {
      type: Date,
      required: true,
    },

    end_at: {
      type: Date,
      default: null,
    },
    byweekday: {
      type: [
        {
          type: String,
          enum: [
            "SUN",
            "MON",
            "TUE",
            "WED",
            "THU",
            "FRI",
            "SAT",
          ],
        },
      ],
      default: [],
    },

    next_run_at: {
      type: Date,
      required: true,
    },

    timezone: {
      type: String,
      required: true,
      default: "UTC",
      trim: true,
    },

    reminderMode: { type: [String], default: [] },

    is_active: {
      type: Boolean,
      default: true,
    },

    last_run_at: {
      type: Date,
      default: null,
    },

    last_generated_task_uuid: {
      type: Schema.Types.ObjectId,
      default: null,
      ref: "EventTask",
    },

    created_by_uuid: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "User",
      index: true,
    },

    created_by_name: {
      type: String,
      default: null,
      trim: true,
    },

    is_deleted: {
      type: Boolean,
      default: false,
      index: true,
    },

    deleted_at: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
    versionKey: false,
  },
);

export const RecurringTaskModal = mongoose.model("recurring_tasks", RecurringTaskSchema);
