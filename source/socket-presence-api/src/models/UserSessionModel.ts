import { Schema, model } from "mongoose";
import { UserSessionAttributes } from "./request/UserSessionAttributes";

const UserSessionSchema: Schema<UserSessionAttributes> = new Schema(
  {
    userUuid: {
      type: String,
      default: null,
      trim: true,
    },
    userId: {
      type: String,
      default: null,
      trim: true,
    },
    companyUuid: {
      type: String,
      default: null,
      trim: true,
    },
    agencyUuid: {
      type: String,
      default: null,
      trim: true,
    },
    siteId: {
      type: String,
      default: null,
      trim: true,
    },
    fullName: {
      type: String,
      default: null,
      trim: true,
    },
    email: {
      type: String,
      default: null,
      trim: true,
    },
    domain: {
      type: String,
      default: null,
      trim: true,
    },
    extension: {
      type: String,
      default: null,
      trim: true,
    },
    onCall: {
      type: Boolean,
      default: false,
    },
    online: {
      type: Boolean,
      default: false,
    },
    webOnline: {
      type: Boolean,
      default: false,
    },
    mobileOnline: {
      type: Boolean,
      default: false,
    },
    desktopOnline: {
      type: Boolean,
      default: false,
    },
    socketId: {
      type: [String],
      default: null,
      trim: true,
    },
    lastCall: {
      type: Date,
      default: null,
    },
    lastSeen: {
      type: Date,
      default: null,
    },
    callId: {
      type: String,
      default: null,
      trim: true,
    },
    sipCallId: {
      type: String,
      default: null,
      trim: true,
    },
    deviceType: {
      type: String,
      default: null,
      trim: true,
    },
    callMetadata: {
      type: Object,
      default: null,
      trim: true,
    },
    // deviceToken: {
    //     type: String,
    //     default: null,
    //     trim: true,
    // },
    // deviceTokenVoip: {
    //     type: String,
    //     default: null,
    //     trim: true,
    // },
    // settings: {
    //     type: Schema.Types.Mixed,
    //     default: null,
    // },
    status: {
      type: String,
      enum: ["online", "holiday", "away", "busy", "dnd", "offline"],
      default: "online",
      trim: true,
    },
    timeObj: {
      type: Object,
      default: null,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

export const UserSessionModel = model<UserSessionAttributes>(
  "user_session",
  UserSessionSchema
);

//////////////////////////
// createContainer ~ response: user_session
// Sample Document Structure: {
//   id: '38163d4f-fd42-45b5-bb4c-d01458cca809',
//   created_at: 1722851583483,
//   updated_at: 1722851583483,
//   userId: '1401',
//   domain: '170419596008.sip.nextere.com',
//   onCall: false,
//   online: true,
//   web_online: true,
//   mobile_online: false,
//   desktop_online: false,
//   socketId: [ 'zlexbj_ixP003uYvAABJ' ],
//   last_call: null,
//   last_seen: 1725521305785,
//   callId: null,
//   device_type: 'android',
//   device_token: 'fSmU98GZSmWQK3JaKIy4T6:APA91bG1RZDUHyWAhf8latwMqpljmuU1RPL2kskFdXBWqiSYok57yZnUMhDZlZAO7IxmFpnHm4_sgU0lXM3_nm7ioIqqWqKXWYVuJfrQetySJ08JlOC2AjKEfE84B93gyOrmYTYvo_2N',
//   device_token_voip: null,
//   _rid: 'Tl4RAMJN4EkaAAAAAAAAAA==',
//   _self: 'dbs/Tl4RAA==/colls/Tl4RAMJN4Ek=/docs/Tl4RAMJN4EkaAAAAAAAAAA==/',
//   _etag: '"1700eead-0000-4d00-0000-66d981d10000"',
//   _attachments: 'attachments/',
//   status: 'online',
//   timeObj: { holiday_start_date: null, holiday_end_date: null },
//   _ts: 1725530577
// }
//////////////////////////

//////////////////////////
// {
//     "id": "746c5c13-4c13-4b14-a8ef-856842b4eb72",
//     "userId": "1662",
//     "startTimestamp": 1714435200000,
//     "endTimestamp": 1714521599999,
//     "joinTimestamp": 1714459849091,
//     "leaveTimestamp": 1714460995366,
//     "onCall": false,
//     "online": false,
//     "socketId": [],
//     "domain": "170691134641.sip.nextere.com",
//     "_rid": "cRxpANSQyC0BAAAAAAAAAA==",
//     "_self": "dbs/cRxpAA==/colls/cRxpANSQyC0=/docs/cRxpANSQyC0BAAAAAAAAAA==/",
//     "_etag": "\"3d009b50-0000-0100-0000-67105f020000\"",
//     "_attachments": "attachments/",
//     "callId": null,
//     "last_seen": 1729062918365,
//     "web_online": false,
//     "mobile_online": false,
//     "desktop_online": false,
//     "status": "online",
//     "timeObj": {
//         "holiday_start_date": null,
//         "holiday_end_date": null
//     },
//     "_ts": 1729126146
// }
//////////////////////////
