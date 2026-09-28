import { model, Schema } from "mongoose";
import { v4 as uuidv4 } from "uuid";

const alertRecipientSchema = new Schema(
  {
    uuid: {
      type: String,
      default: uuidv4,
      required: true,
      unique: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    email: { type: String, default: null, trim: true },
    phone: { type: String, default: null, trim: true },
    is_active: { type: Boolean, default: true, index: true },
    updated_by: { type: String, default: null },
  },
  {
    collection: "alert_recipients",
    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
    versionKey: false,
  },
);

alertRecipientSchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret._id;
    return ret;
  },
});

const AlertRecipient = model("AlertRecipient", alertRecipientSchema);

export default AlertRecipient;
