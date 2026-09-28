import { Schema, model } from "mongoose";
import { NotificationAttributes } from "./request/NotificationAttributes";

const NotificationSchema: Schema<NotificationAttributes> = new Schema(
  {
    uuid: {
      type: String,
      default: null,
      trim: true,
    },
    domain: {
      type: String,
      default: null,
      trim: true,
    },
    type: {
      type: String,
      default: null,
      trim: true,
    },
    channel_category: {
      type: String,
      default: null,
      trim: true,
    },
    value: {
      type: String,
      default: null,
      trim: true,
    },
    from: {
      type: String,
      default: null,
      trim: true,
    },
    name: {
      type: String,
      default: null,
      trim: true,
    },
    didNumber: {
      type: String,
      default: null,
      trim: true,
    },
    didName: {
      type: String,
      default: null,
      trim: true,
    },
    time: {
      type: Date,
      default: null,
    },
    duration: {
      type: String,
      default: null,
      trim: true,
    },
    vmFile: {
      type: String,
      default: null,
      trim: true,
    },
    accountCode: {
      type: String,
      default: null,
      trim: true,
    },
    companyUuid: {
      type: String,
      default: null,
      trim: true,
    },
    extension: {
      type: String,
      default: null,
      trim: true,
    },
    userUuid: {
      type: String,
      default: null,
      trim: true,
    },
    unread: {
      type: Boolean,
      default: true,
      trim: true,
    },
    description: {
      type: String,
      default: null,
      trim: true,
    },
    details: {
      type: Object,
      default: null,
      trim: true,
    },
    chatId: {
      type: String,
      default: null,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

export const NotificationModel = model<NotificationAttributes>(
  "notification",
  NotificationSchema
);

//////////////////////////
// {
//     "domain": "170691134641.sip.nextere.com",
//     "type": "sms",
//     "value": "",
//     "from": "+14424461644",
//     "name": "",
//     "didNumber": "+13465095407",
//     "didName": "",
//     "time": 1717669712000,
//     "duration": 0,
//     "vmfile": "",
//     "accountcode": "746c5c13-4c13-4b14-a8ef-856842b4eb72",
//     "extension": "1662",
//     "user_uuid": "746c5c13-4c13-4b14-a8ef-856842b4eb72",
//     "unread": false,
//     "created_at": 1717669713113,
//     "updated_at": 1717669713113,
//     "description": "You have received an SMS from +14424461644",
//     "id": "f51f6228-3339-4050-b6b3-5c1a79c891bc",
//     "_rid": "cRxpAOFGwooBAAAAAAAAAA==",
//     "_self": "dbs/cRxpAA==/colls/cRxpAOFGwoo=/docs/cRxpAOFGwooBAAAAAAAAAA==/",
//     "_etag": "\"26003d62-0000-0100-0000-666c66690000\"",
//     "_attachments": "attachments/",
//     "_ts": 1718380137
// }
//////////////////////////
