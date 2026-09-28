import { Schema, model } from "mongoose";
import { UserActivityQueueAttributes } from "./request/UserActivityQueueAttributes";

const UserActivityQueueSchema: Schema<UserActivityQueueAttributes> = new Schema(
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
    sessionId: {
      type: String,
      default: null,
      trim: true,
    },
    siteId: {
      type: String,
      default: null,
      trim: true,
    },
    socketId: {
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
    deviceType: {
      type: String,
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
    sessionType: {
      type: String,
      default: null,
      trim: true,
    },
    data: {
      type: [Schema.Types.Mixed],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

export const UserActivityQueueModel = model<UserActivityQueueAttributes>(
  "activity_queue",
  UserActivityQueueSchema,
);

//////////////////////////
// createContainer ~ response: activity_queue
// Container Schema Info: {
//   id: 'activity_queue',
//   partitionKey: { paths: [ '/_partitionKey' ], kind: 'Hash' },
//   indexingPolicy: {
//     indexingMode: 'consistent',
//     automatic: true,
//     includedPaths: [ [Object] ],
//     excludedPaths: [ [Object] ]
//   },
//   uniqueKeyPolicy: undefined,
//   defaultTtl: undefined
// }
// socketId: socket.id,
// userId: doc.userId,
// domain: doc.domain,
// uuid: doc.uuid,
// device_type: doc.device_type || null,
// device_token: doc.device_token || null,
// device_token_voip: doc.device_token_voip || null,
// data: doc.data,
// session_type: "socket_connect/socket_disconnect",
// timestamp: currentTimestamp,
//////////////////////////
