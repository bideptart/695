import mongoose from "mongoose";
mongoose.set("debug", true); // Enables query logging
const InviteSchema = new mongoose.Schema(
  {
    uuid: { type: String, required: true, unique: true }, // Unique identifier
    userUuid: { type: String, default: null }, // Reference to user
    meeting_uuid: { type: String, default: null },
    name: { type: String, default: null },
    email: { type: String, default: null },
    phone: { type: String, default: null },
    type: { type: String, enum: ["Member", "User", "Contact", "Other"] },
  },
  {
    timestamps: true,
  }
);

export const Meeting = mongoose.model("Invite", InviteSchema);
