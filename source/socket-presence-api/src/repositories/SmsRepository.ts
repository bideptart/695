import moment from "moment";
import { UserSessionModel } from "@/models/UserSessionModel";
import { NotificationModel } from "@/models/NotificationModel";
import { SMSDoc } from "@/interfaces/SmsInterface";
import { AuthRepository } from "./AuthRepository";
import { NotificationRepository } from "./NotificationRepository";
import { NatsController } from "@/controllers/NatsController";
import { sleep } from "@/utils/commonUtils";

export class SmsRepository {
    public static async pushInboundSMS(doc: SMSDoc): Promise<any> {
        return new Promise(async (resolve) => {

            if (
                doc?.from &&
                doc?.didNumber &&
                doc?.extension &&
                doc?.domain &&
                doc?.message
            ) {
                try {
                    /** const filterUserId = doc.extension.map((item) => item).join(","); */
                    const filterUserId = [doc.extension];
                    // Find users with matching userId(s)
                    const userDocuments = await UserSessionModel.find({
                        // userId: { $in: doc.extension }
                        userId: {
                            $in: filterUserId,
                        },
                        domain: doc?.domain,
                    });
                    if (userDocuments.length > 0) {
                        for (const userDocument of userDocuments) {
                            // SocketController.emitRoom(
                            //   `${userDocument.userId}${userDocument.domain}`,
                            //   "inbound-sms",
                            //   doc
                            // );
                            NatsController.publishEvent("socket.emitRoom", {
                                socketId: `${userDocument.userId}${userDocument.domain}`,
                                emitter: "inbound-sms",
                                payload: doc,
                            });
                            // Trigger SMS event handler
                            // CallController.eslSMSEvent(doc); // If this function is required, you can add it back

                            /*
                              Temp Stp need to add uuid here required
                              AuthRepository.updateInboundSMSCountNew(doc);
                              */
                        }
                    }
                } catch (error) {
                    console.error("Error in pushInboundSMS:", error);
                }
                resolve({
                    status: 200,
                    data: [],
                });
            } else {
                resolve({
                    status: 422,
                    msg: "Missing required fields.",
                });
            }
        });
    }

    public static async notificationSend(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (
                doc?.extension &&
                doc?.type &&
                doc?.domain &&
                doc?.from &&
                // doc?.didNumber &&
                doc?.time
            ) {

                try {
                    let userUuid: string = "";
                    let socketId: Array<any> = [];
                    let description: string = doc?.description ?? "";

                    if (doc?.type === "missedcall") {
                        description = `You have a missed call from ${doc?.from}`;
                    } else if (doc?.type === "sms") {
                        description = `You have received an SMS from ${doc?.from}`;
                    } else if (
                        doc?.type === "voicemail" ||
                        doc?.type === "voicemailgroup"
                    ) {
                        description = `You have received a voicemail from ${doc?.from}`;
                    } else if (doc?.type === "omni_channel") {
                        let capitalizedChannelCategory = doc?.channel_category
                            ? doc.channel_category.charAt(0).toUpperCase() + doc.channel_category.slice(1)
                            : "";
                        description = `You have received sms an from ${capitalizedChannelCategory}`;
                        doc.description = description;
                    } else if (doc?.type === "meeting_reminder") {

                    }

                    const userDocument = await UserSessionModel.findOne({
                        userId: doc?.extension,
                        domain: doc?.domain,
                    });
                    if (userDocument) {
                        userUuid = userDocument?.userUuid;
                        socketId = userDocument?.socketId;

                        if (
                            doc?.type === "missedcall" ||
                            doc?.type === "voicemail" ||
                            doc?.type === "voicemailgroup"
                        ) {
                            const { type, ...rest } = doc;
                            const data = {
                                ...rest,
                                type: doc?.type,
                                status: userDocument?.online
                                    ? userDocument?.onCall
                                        ? "busy"
                                        : "online"
                                    : "offline",
                            };

                            AuthRepository.voicemailActivity({
                                extension: doc?.extension,
                                domain: doc?.domain,
                                data: data,
                            });
                        }
                    }

                    const notificationDocument = await NotificationModel.create({
                        ...doc,
                        channel_category: doc?.channel_category ?? null,
                        uuid: userUuid,
                        chatId: doc?.meeting_id ?? null,
                        userUuid: userUuid,
                        time: moment.utc(doc.time).toDate(),
                        unread: true,
                        description: description,
                        details: {
                            meetingId: doc?.meetingId,
                            eventTaskId: doc?.eventTaskId,
                            category: doc?.category,
                            startUtc: doc?.startUtc,
                            endUtc: doc?.endUtc
                        },
                        createdAt: moment.utc().toDate(),
                        updatedAt: moment.utc().toDate(),
                    });

                    if (doc?.type == 'omni_channel') {
                        socketId.forEach((val) => {
                            NatsController.publishEvent("socket.emitSocketId", {
                                socketId: val,
                                emitter: "omni-channel",
                                payload: { omni_details: doc },
                            });
                        });

                        const omniSummary = await NotificationRepository.omniChannelUnreadSummary({
                            uuid: userUuid,
                        });
                        const unreadOmniCount = omniSummary.unreadOmniCount || 0;
                        const omniChannelCounts = omniSummary.omniChannelCounts || [];

                        socketId.forEach((val) => {
                            NatsController.publishEvent("socket.emitSocketId", {
                                socketId: val,
                                emitter: "notification-unread",
                                payload: { unreadOmniCount, omniChannelCounts },
                            });
                        });

                        resolve({
                            status: 200,
                            unreadOmniCount,
                            omniChannelCounts,
                            data: [notificationDocument],
                        });
                    } else {
                        await sleep(1000);
                        // Unread Count All
                        const unreadResult = await NotificationRepository.notificationUnreadCount({ uuid: userUuid });
                        const unreadCount = unreadResult.unread || 0;
                        // Unread Count SMS
                        const unreadResultSMS = await NotificationRepository.notificationUnreadCount({ uuid: userUuid, type: "sms" });
                        const unreadCountSMS = unreadResultSMS.unread || 0;
                        // Unread Count Omni Channel
                        const omniSummary = await NotificationRepository.omniChannelUnreadSummary({
                            uuid: userUuid,
                        });
                        const unreadOmniCount = omniSummary.unreadOmniCount || 0;
                        const omniChannelCounts = omniSummary.omniChannelCounts || [];
                        let unreadTaskCount: number | undefined;
                        if (doc?.type === "calendar_task") {
                            const unreadResultTask = await NotificationRepository.notificationUnreadCount({
                                uuid: userUuid,
                                type: "calendar_task",
                            });
                            unreadTaskCount = unreadResultTask.unread || 0;
                        }
                        socketId.forEach((val) => {
                            // General event broadcast starts 

                            NatsController.publishEvent("socket.emitSocketId", {
                                socketId: val,
                                emitter: doc.type,
                                payload: doc.payload,
                            });
                            // General event broadcast ends 
                            NatsController.publishEvent("socket.emitSocketId", {
                                socketId: val,
                                emitter: "notification-unread",
                                payload: {
                                    unread: unreadCount,
                                    unreadSMS: unreadCountSMS,
                                    unreadOmniCount,
                                    omniChannelCounts,
                                    ...(doc?.type === "calendar_task" ? { unreadTaskCount } : {}),
                                },
                            });
                        });

                        if (doc.type == "sms") {
                            await SmsRepository.pushInboundSMS(doc);
                        }

                        resolve({
                            status: 200,
                            unread: unreadCount,
                            unreadSMS: unreadCountSMS,
                            unreadOmniCount,
                            omniChannelCounts,
                            data: [notificationDocument],
                        });
                    }
                } catch (error) {
                    console.error(
                        "SmsRepository ~ notificationSend ~ error: ",
                        error.message
                    );
                    resolve({
                        status: 422,
                        data: [
                            {
                                msg: error.message,
                            },
                        ],
                    });
                }
            } else {
                resolve({
                    status: 422,
                    data: [
                        {
                            msg: "Missing required fields.",
                        },
                    ],
                });
            }
        });
    }

    /**
      public static async pushVoicemailNotification(doc: { extension: any; domain: string; count: number; persist: boolean; data: any; }): Promise<any> {
          return new Promise((resolve) => {
              (async () => {
                  if (doc.extension && doc.domain && doc.count && typeof doc.persist === "boolean") {
                      try {
                          const userDocument = await UserSessionModel.findOne({ userId: doc?.extension }).lean();
  
                          if (userDocument) {
                              // SocketController.emitRoom(`${doc.extension}${doc.domain}`, "voicemail-notification", doc);
                              NatsController.publishEvent("socket.emitRoom", {
                                  socketId: `${doc.extension}${doc.domain}`,
                                  emitter: "voicemail-notification",
                                  payload: doc,
                              });
                              if (doc?.persist) {
                                  AuthRepository.voicemailActivity(doc);
                              }
                          }
  
                          resolve({
                              status: 200,
                              data: [],
                          });
                      } catch (error: any) {
                          console.error(
                              "CallController ~ pushVoicemailNotification ~ error: ",
                              error?.message,
                          );
                          resolve({
                              status: 422,
                              data: [{ msg: error.message }],
                          });
                      }
                  } else {
                      resolve({
                          status: 422,
                          data: [{ msg: "Missing required fields." }],
                      });
                  }
              })();
          });
      }
      */
}
