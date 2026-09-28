import mongoose from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { IBrandAttributes } from "./request/IBrandAttributes";
const contactSchema = new mongoose.Schema<IBrandAttributes>(
  {
    uuid: {type: String,
      required: true,
      unique: true,
      default: uuidv4,
    },
    companyUuid: { type: String, required: true },
    siteUuid: { type: String, default: null },
    creatorUuid: { type: String, required: true },
    entityType: { type: String, required: true },
    companyName: { type: String, required: true },
    displayName: { type: String, required: true },
    firstName: { type: String, default: null },
    lastName: { type: String, default: null },
    brandId: { type: String, required: true },
    cspId: { type: String, default: null},
    website: { type: String, default: null},
    ein: { type: String, default: null },
    einIssuingCountry: { type: String, default: null },
    phone: { type: String, default: null },
    street: { type: String, default: null },
    city: { type: String, default: null },
    state: { type: String, default: null },
    postalCode: { type: String, default: null },
    country: { type: String, default: null },
    email: { type: String, default: null },
    brandRelationship: { type: String, default: null },
    vertical: { type: String, default: null },
    universalEin: { type: String, default: null },
    mobilePhone: { type: String, default: null },
    businessContactEmail: { type: String, default: null },
    stockSymbol: { type: String, default: null },
    stockExchange: { type: String, default: null },
    status: {type: String,default: null},
    identityStatus: {type: String,default: null},
   
  },
  {
    timestamps: true, // Automatically creates `createdAt` and `updatedAt` fields
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Define composite key: company_id, creator_uuid, and phone
// contactSchema.index(
//   { companyUuid: 1, creator_uuid: 1, phone: 1 },
//   { unique: true }
// );

export const BrandModel = mongoose.model<IBrandAttributes>("Brands", contactSchema);
