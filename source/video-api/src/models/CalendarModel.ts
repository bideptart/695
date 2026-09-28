import mongoose, { Schema } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { ICalendarAttributes } from "./request/ICalendarAttributes";

// mongoose.set("debug", true); // Enables query logging
const CalendarSchema: Schema<ICalendarAttributes> = new mongoose.Schema(
  {
    uuid: {
      type: String,
      required: true,
      unique: true,
      default: uuidv4,
    },
    userId: { type: String, default: null },
    companyId: { type: String, default: null },
    siteId: { type: String, default: null },
    googleAccessToken: { type: String, default: null },
    outlookAccessToken: { type: String, default: null },
    googleCalendarId: { type: String, default: null },
    outlookCalendarId: { type: String, default: null }
  },
  {
    timestamps: true,
  }
);

export const Calendar = mongoose.model("calendar", CalendarSchema);
