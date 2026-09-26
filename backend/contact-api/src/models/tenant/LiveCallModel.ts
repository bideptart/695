import mongoose, { Schema } from "mongoose";

export const LiveCallSchema = new Schema<any>(
  {
  },
  {
    timestamps: { createdAt: "created_at" },
    collection: "live_calls",
    strict: false
  },
);

const LiveCallModel = mongoose.model<any>("LiveCall", LiveCallSchema);

export default LiveCallModel;
