import mongoose from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { IContactAttributes } from "./request/IContactAttributes";
const contactSchema = new mongoose.Schema<IContactAttributes>(
  {
    uuid: {
      type: String,
      required: true,
      unique: true,
      default: uuidv4,
    },
    firstName: { type: String, required: true },
    lastName: { type: String },
    dob: { type: Date },
    phone: { type: String, required: true },
    email: { type: String },
    gender: { type: String, required: true },
    companyUuid: { type: String },
    siteUuid: { type: String }, // Optional, can be empty
    creatorUuid: { type: String },
    domain: { type: String },
    profile: { type: String, required: false },
    contactPic: {
      type: String,
      default: null,
    },
    mode: {
      type: String,
      enum: ["ivr", "extension", "department"],
      required: false,
    },
    modeUuid: {
      type: String,
      required: false,
    },
  },
  {
    timestamps: true, // Automatically creates `createdAt` and `updatedAt` fields
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Define composite key: company_id, creator_uuid, and phone
contactSchema.index(
  { company_id: 1, creator_uuid: 1, phone: 1 },
  { unique: true }
);

export const ContactModel = mongoose.model<IContactAttributes>("Contact", contactSchema);
