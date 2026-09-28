import { UserActivityAttributes } from "./request/UserActivityAttributes";
import { Schema, model } from "mongoose";

const UserActivitySchema: Schema<UserActivityAttributes> = new Schema(
  {
    userId: {
      type: String,
      default: null,
      trim: true,
    },
    userUuid: {
      type: String,
      default: null,
      trim: true,
    },
    domain: {
      type: String,
      default: null,
      trim: true,
    },
    sessionId: {
      type: String,
      default: null,
      trim: true,
    },
    socketId: {
      type: [String],
      default: [],
      trim: true,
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
    email: {
      type: String,
      default: null,
      trim: true,
    },
    joinTimestamp: {
      type: Date,
      default: null,
    },
    leaveTimestamp: {
      type: Date,
      default: null,
    },
    type: {
      type: String,
      default: null,
      trim: true,
    },
    sessionType: {
      type: String,
      default: null,
      trim: true,
    },
    closureType: {
      type: String,
      default: null,
      trim: true,
    },
    activityItem: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    data: {
      type: [Schema.Types.Mixed],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

export const UserActivityModel = model<UserActivityAttributes>(
  "user_activity",
  UserActivitySchema
);

//////////////////////////
// createContainer ~ response: user_activity
// Sample Document Structure: {
//   id: '931b6849-5b16-42fb-9fd8-bf795967d9e0',
//   userId: '4321',
//   domain: '170419596008.sip.nextere.com',
//   socketId: '',
//   joinTimestamp: 1719475515000,
//   leaveTimestamp: 1719475531348,
//   type: 'call',
//   data: [
//     {
//       'Call-ID': '931b6849-5b16-42fb-9fd8-bf795967d9e0',
//       'Event-Category': 'presence',
//       'Event-Name': 'update',
//       'Event-Package': 'dialog',
//       Expires: '3600',
//       Direction: 'recipient',
//       From: 'sip:4321@170419596008.sip.nextere.com',
//       'From-User': '4321',
//       'From-Realm': '170419596008.sip.nextere.com',
//       To: 'sip:919988002901@170419596008.sip.nextere.com',
//       'To-User': '919988002901',
//       'To-Realm': '170419596008.sip.nextere.com',
//       State: 'confirmed',
//       Time: '2024-06-27T08:05:15.000643081Z'
//     },
//     {
//       'Call-ID': '931b6849-5b16-42fb-9fd8-bf795967d9e0',
//       'Event-Category': 'presence',
//       'Event-Name': 'update',
//       'Event-Package': 'dialog',
//       Expires: '3600',
//       Direction: 'recipient',
//       From: 'sip:4321@170419596008.sip.nextere.com',
//       'From-User': '4321',
//       'From-Realm': '170419596008.sip.nextere.com',
//       To: 'sip:919988002901@170419596008.sip.nextere.com',
//       'To-User': '919988002901',
//       'To-Realm': '170419596008.sip.nextere.com',
//       State: 'ended',
//       Time: '2024-06-27T08:05:31.34877251Z'
//     }
//   ],
//   _rid: 'Tl4RAM15IUdlAAAAAAAAAA==',
//   _self: 'dbs/Tl4RAA==/colls/Tl4RAM15IUc=/docs/Tl4RAM15IUdlAAAAAAAAAA==/',
//   _etag: '"0100b626-0000-4d00-0000-667d1d4b0000"',
//   _attachments: 'attachments/',
//   _ts: 1719475531
// }
//////////////////////////

//////////////////////////
// {
//     "userId": "1662",
//     "socketId": "Fu8_fD7m5OQTzKA-AAAB",
//     "domain": "170691134641.sip.nextere.com",
//     "data": {
//         "device_type": "desktop",
//         "browser_version": "Chrome - 124",
//         "os_version": "windows"
//     },
//     "id": "119ba41f-f7d3-47da-9357-8844212f7231",
//     "joinTimestamp": 1714459849091,
//     "leaveTimestamp": 1714460995366,
//     "type": "session",
//     "session_type": "online",
//     "activityItem": [],
//     "_rid": "cRxpAI5nZesBAAAAAAAAAA==",
//     "_self": "dbs/cRxpAA==/colls/cRxpAI5nZes=/docs/cRxpAI5nZesBAAAAAAAAAA==/",
//     "_etag": "\"af01b6bb-0000-0100-0000-663099430000\"",
//     "_attachments": "attachments/",
//     "_ts": 1714460995
// }
//////////////////////////
