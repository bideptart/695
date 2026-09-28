import { model, Schema } from "mongoose";
import { v4 as uuidv4 } from "uuid";

const otpCountrySchema = new Schema(
  {
    uuid: {
      type: String,
      default: uuidv4,
      required: true,
      unique: true,
      index: true,
    },
    source_id: { type: Number, default: null, index: true },
    countrycode: { type: String, default: null },
    alpha2code: { type: String, required: true, unique: true, index: true },
    countryprefix: { type: String, default: null },
    currency: { type: String, default: null },
    countryname: { type: String, default: null, index: true },
    otp_allowed: { type: Boolean, required: true, default: false, index: true },
    updated_by: { type: String, default: null },
  },
  {
    collection: "otp_countries",
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
    versionKey: false,
  },
);

otpCountrySchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret._id;
    return ret;
  },
});

const OtpCountry = model("OtpCountry", otpCountrySchema);

export default OtpCountry;
