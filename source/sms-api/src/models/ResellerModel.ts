import mongoose from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { IResellerAttributes } from "./request/IResellerAttributes";
const resellerSchema = new mongoose.Schema<IResellerAttributes>(
  {
    uuid: {type: String,
      required: true,
      unique: true,
      default: uuidv4,
    },
    companyUuid: { type: String, required: true },
    siteUuid: { type: String, default: null },
    creatorUuid: { type: String, required: true },
    companyName: { type: String, required: true },
    phone: { type: String, default: null },
    email: { type: String, default: null },
    resellerId: { type: String, default: null },
     cspId: { type: String, default: null }
  },
  {
    timestamps: true, 
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

export const ResellerModel = mongoose.model<IResellerAttributes>("resellers", resellerSchema);
