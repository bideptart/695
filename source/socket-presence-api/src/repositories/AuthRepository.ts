/* prettier-ignore */
// import { HttpException } from "@/exceptions/HttpException";
import moment from "moment-timezone";
import { Op } from "sequelize";
// import secret from "@/config/secret";
import { UserActivityModel } from "@/models/UserActivityModel";
import { UserSessionModel } from "@/models/UserSessionModel";
import { UserActivityQueueModel } from "@/models/UserActivityQueueModel";
import { NotificationRepository } from "./NotificationRepository";
import { NotificationModel } from "@/models/NotificationModel";
import { UpdateInboundSMSCountNew } from "@/interfaces/SmsInterface";
import { sleep } from "@/utils/commonUtils";
import { NatsController } from "@/controllers/NatsController";
import { Meeting } from "@/models/MeetingModel";
import { CampaignEventLogs } from "@/models/CampaignEventLogs";
import { MeetLogModel } from "@/models/MeetLogModel";
import { MeetParticipantLogModel } from "@/models/MeetParticipantLogModel";
import { ChatModel } from "@/models/ChatModel";
import QueueModel from "@/models/QueueModel";
import QueueAgentModel from "@/models/QueueAgentModel";
import LiveCallModel from "@/models/LiveCallModel";
let sessionTask = false;

export class AuthRepository {
    public static async handleQueueTask(): Promise<any> {
        if (sessionTask) {
            sessionTask = false;
            try {
                const documents: any[] = await UserActivityQueueModel.find({}).sort({
                    createdAt: 1,
                });

                if (documents.length > 0) {
                    for (const queueDoc of documents) {
                        const { sessionType, _id, ...rest } = queueDoc.toObject();

                        if (sessionType === "socket_connect") {
                            await AuthRepository.socketConnect(rest);
                        } else if (sessionType === "socket_disconnect") {
                            await AuthRepository.socketDisconnect(rest);
                        }

                        await UserActivityQueueModel.findByIdAndDelete(_id);
                    }

                    // Re-run the task after a 10-second delay
                    setTimeout(() => {
                        AuthRepository.handleQueueTask();
                    }, 10000);
                } else {
                    // No documents, retry after 10 seconds
                    setTimeout(() => {
                        AuthRepository.handleQueueTask();
                    }, 10000);
                }
            } catch (error: any) {
                console.error("Error in handleQueueTask:", error);
                // Retry after 10 seconds in case of an error
                setTimeout(() => {
                    AuthRepository.handleQueueTask();
                }, 10000);
            }
        } else {
            // If sessionTask is false, retry after 10 seconds
            setTimeout(() => {
                AuthRepository.handleQueueTask();
            }, 10000);
        }
    }

    public static async publishGeneralEvent(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                let socketIdArr: any = [];
                for (let member of doc) {
                    const userSession: any = await UserSessionModel.findOne({
                        userUuid: member?.user_uuid,
                        extension: member?.extension,
                    });
                    socketIdArr = socketIdArr.concat(userSession?.socketId || []);
                }

                NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socketIdArr,
                    emitter: "user-publish-general-event",
                    payload: doc,
                });

                resolve({
                    status: 200,
                    data: [],
                });
            } catch (error: any) {
                console.error("AuthRepository ~ getOnlineSocketId ~ error:", error);
                resolve({
                    status: 200,
                    data: [],
                });
            }
        });
    }

    public static async roleChangeEvent(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                let socketIdArr: any = [];

                for (let member of doc) {
                    const userSession: any = await UserSessionModel.findOne({
                        userUuid: member?.user_uuid,
                        extension: member?.extension,
                    });
                    socketIdArr = socketIdArr.concat(userSession?.socketId || []);
                }

                NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socketIdArr,
                    emitter: "role-change-event",
                    payload: doc,
                });

                resolve({
                    status: 200,
                    data: [],
                });
            } catch (error: any) {
                console.error("AuthRepository ~ getOnlineSocketId ~ error:", error);
                resolve({
                    status: 200,
                    data: [],
                });
            }
        });
    }

    // public static async changeVideoStatus(doc: any): Promise<any> {
    //   return new Promise(async (resolve) => {
    //     try {
    //       console.error("AuthRepository ~ changeVideoStatus ~ doc:", doc);

    //       let socketIdArr: any = [];
    //       console.error(doc, 'doc');

    //       for (let member of doc) {
    //         const userSession: any = await UserSessionModel.findOne({
    //           userUuid: member?.user_uuid,
    //           extension: member?.extension,
    //         });
    //         socketIdArr = socketIdArr.concat(userSession?.socketId || []);
    //       }
    //       console.error(socketIdArr, 'socketIdArr');

    //       NatsController.publishEvent("socket.emitSocketId", {
    //         socketId: socketIdArr,
    //         emitter: "role-change-event",
    //         payload: doc,
    //       });

    //       resolve({
    //         status: 200,
    //         data: [],
    //       });
    //     } catch (error:any) {
    //       console.error("AuthRepository ~ getOnlineSocketId ~ error:", error);
    //       resolve({
    //         status: 200,
    //         data: [],
    //       });
    //     }
    //   });
    // }

    public static async prosodyEvents(request: any): Promise<any> {
        try {
            if (request?.body) {
                const body = request?.body[0];
                const event_type = body["event_type"];

                if (
                    [
                        "room_created",
                        "occupant_joined",
                        "occupant_leaving",
                        "room_destroyed",
                    ].includes(event_type)
                ) {
                    const room = body["room"].slice(
                        body["room"].indexOf("(") + 1,
                        body["room"].indexOf("@"),
                    );

                    if (event_type === "room_created") {
                        await MeetLogModel.create({
                            chatId: room,
                            startAt: new Date(),
                            endAt: null,
                        });
                    }

                    if (event_type === "occupant_joined") {
                        const jid = body["jid"].split("/")[1];

                        if (jid !== "focus") {
                            const meetlogResult = await MeetLogModel.findOne({
                                chatId: room,
                                isActive: true,
                            });

                            if (meetlogResult) {
                                await MeetParticipantLogModel.findOneAndUpdate(
                                    {
                                        jid,
                                        endAt: null,
                                    },
                                    {
                                        meetLogId: meetlogResult._id,
                                        chatId: room,
                                        startAt: new Date(),
                                        endAt: null,
                                    },
                                    {
                                        upsert: true,
                                        new: true,
                                    },
                                );
                            }
                        }
                    }

                    if (event_type === "occupant_leaving") {
                        const jid = body["jid"].split("/")[1];

                        if (jid !== "focus") {
                            const meetlogResult = await MeetLogModel.findOne({
                                chatId: room,
                            }).sort({
                                createdAt: -1,
                            });

                            if (meetlogResult) {
                                const participantLogResult =
                                    await MeetParticipantLogModel.findOneAndUpdate(
                                        {
                                            jid,
                                            endAt: null,
                                        },
                                        {
                                            endAt: new Date(),
                                        },
                                        {
                                            new: true,
                                        },
                                    );

                                if (participantLogResult) {
                                    const activeMeetCount =
                                        await MeetParticipantLogModel.countDocuments({
                                            userUuid: participantLogResult.userUuid,
                                            endAt: null,
                                        });

                                    if (!activeMeetCount) {
                                        const sessionResult: any =
                                            await UserSessionModel.findOneAndUpdate(
                                                {
                                                    userUuid: participantLogResult.userUuid,
                                                },
                                                {
                                                    $set: {
                                                        onCall: false,
                                                    },
                                                },
                                                {
                                                    new: true,
                                                },
                                            );

                                        const emitData = {
                                            userId: sessionResult.userId,
                                            onCall: sessionResult.onCall,
                                            online: sessionResult.online,
                                            status: sessionResult.status || "",
                                            timeObj: sessionResult.timeObj || {
                                                socket_status: sessionResult.status,
                                                holiday_start_date: null,
                                                holiday_end_date: null,
                                            },
                                        };

                                        const listData = [];
                                        const socketData = [];
                                        const sessionDocuments = await UserSessionModel.find({
                                            domain: sessionResult?.domain,
                                        }).exec();
                                        if (sessionDocuments.length > 0) {
                                            for (const sessionDoc of sessionDocuments) {
                                                const activityDocuments = await UserActivityModel.find(
                                                    sessionDoc.socketId?.length ? {
                                                        socketId: sessionDoc.socketId,
                                                    } : { _id: null },
                                                    {
                                                        data: 1,
                                                        joinTimestamp: 1,
                                                        _id: 0,
                                                    },
                                                ).lean();

                                                const sessions = activityDocuments.flatMap((doc) =>
                                                    doc.data.map((d: any) => ({
                                                        ...d,
                                                        joinTimestamp: doc.joinTimestamp,
                                                    })),
                                                );

                                                listData.push({
                                                    userId: sessionDoc.userId,
                                                    onCall: sessionDoc.onCall,
                                                    online: sessionDoc.online,
                                                    status: sessionDoc.status || "",
                                                    timeObj: sessionDoc.timeObj || {
                                                        socket_status: sessionDoc.status,
                                                        holiday_start_date: null,
                                                        holiday_end_date: null,
                                                    },
                                                    sessions,
                                                });

                                                // Merge socket IDs from all sessions
                                                socketData.push(...sessionDoc.socketId);
                                            }
                                        }

                                        NatsController.publishEvent("socket.emitSocketId", {
                                            socketId: socketData,
                                            emitter: "user-presence-list",
                                            payload: listData,
                                        });
                                    }
                                }
                            }
                        }
                    }

                    if (event_type === "room_destroyed") {
                        await MeetLogModel.findOneAndUpdate(
                            {
                                chatId: room,
                                isActive: true,
                            },
                            {
                                isActive: false,
                                endAt: new Date(),
                            },
                        );
                        await Meeting.updateOne(
                            {
                                meetingId: room,
                            },
                            {
                                $set: {
                                    status: "COMPLETED",
                                },
                            },
                        );

                        await ChatModel.findOneAndUpdate(
                            {
                                chatId: room,
                            },
                            {
                                $set: {
                                    isConnected: false,
                                },
                            },
                        );
                    }
                }
            }

            return;
        } catch (err: any) {
            console.error("ChatRepository ~ prosodyEvents - error:", {
                err: err,
                message: err?.message,
            });
        }
    }

    // public static async prosodyEvents(request: any): Promise<any> {
    //   try {
    //     if (request?.body) {
    //       const body = request?.body[0];
    //       const event_type = body['event_type'];

    //       if (['room_created', 'occupant_joined', 'occupant_leaving', 'room_destroyed'].includes(event_type)) {
    //         const room = body['room'].slice(body['room'].indexOf('(') + 1, body['room'].indexOf('@'));

    //         if (event_type === 'room_created') {
    //           await MeetLogModel.create({ chatId: room, startAt: new Date(), endAt: null });
    //           console.error("ChatRepository ~ prosodyEvents ~ event_type:", event_type, room);
    //         }

    //         if (event_type === 'occupant_joined') {
    //           const jid = body['jid'].split('/')[1];
    //           console.error("ChatRepository ~ prosodyEvents ~ event_type:", event_type, room, jid);

    //           if (jid !== 'focus') {
    //             const meetlogResult = await MeetLogModel.findOne({ chatId: room, isActive: true });
    //             if (meetlogResult) {
    //               await MeetParticipantLogModel.findOneAndUpdate(
    //                 { jid, endAt: null },
    //                 { meetLogId: meetlogResult._id, chatId: room, startAt: new Date(), endAt: null },
    //                 { upsert: true, new: true });
    //             }
    //           }
    //         }

    //         if (event_type === 'occupant_leaving') {
    //           const jid = body['jid'].split('/')[1];
    //           console.error("ChatRepository ~ prosodyEvents ~ event_type:", event_type, room, jid);

    //           if (jid !== 'focus') {
    //             const meetlogResult = await MeetLogModel.findOne({ chatId: room }).sort({ createdAt: -1 });
    //             if (meetlogResult) {
    //               const participantLogResult = await MeetParticipantLogModel.findOneAndUpdate(
    //                 { jid, endAt: null },
    //                 { endAt: new Date() },
    //                 { new: true });
    //               console.error("ChatRepository ~ prosodyEvents ~ participantLogResult:", participantLogResult)

    //               if (participantLogResult) {
    //                 const activeMeetCount = await MeetParticipantLogModel.countDocuments({
    //                   userUuid: participantLogResult.userUuid,
    //                   endAt: null
    //                 });
    //                 console.error("ChatRepository ~ prosodyEvents ~ activeMeetCount:", activeMeetCount)

    //                 if (!activeMeetCount) {
    //                   const sessionResult = await UserSessionModel.findOneAndUpdate(
    //                     {
    //                       userUuid: participantLogResult.userUuid,
    //                       "callMetadata.metadata_type": "chat",
    //                       "callMetadata.chatId": participantLogResult.chatId
    //                     },
    //                     {
    //                       $set: {
    //                         onCall: false,
    //                         callMetadata: {}
    //                       }
    //                     },
    //                     { new: true }
    //                   );

    //                   const emitData = {
    //                     userId: sessionResult.userId,
    //                     onCall: sessionResult.onCall,
    //                     // callMetadata: sessionResult.callMetadata || {},
    //                     online: sessionResult.online,
    //                     status: sessionResult.status || "",
    //                     timeObj: sessionResult.timeObj || { socket_status: sessionResult.status, holiday_start_date: null, holiday_end_date: null },
    //                   };

    //                   NatsController.publishEvent("socket.emitSocketId", {
    //                     socketId: sessionResult?.domain,
    //                     emitter: "user-presence-update",
    //                     payload: emitData
    //                   });

    //                   // let result = await ChatModel.findOneAndUpdate(
    //                   //   { chatId: participantLogResult.chatId, "users.uuid": participantLogResult.userUuid },
    //                   //   { $set: { "users.$.callStatus": "idle" } },
    //                   //   { new: true }
    //                   // );

    //                   // if (result) {
    //                   //   for (const rcId of result.users) {
    //                   //     const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
    //                   //     if (receiverSocketID) {
    //                   //       receiverSocketID?.forEach((socket) => {
    //                   //         if (socket?.socketId.length > 0) {
    //                   //           NatsController.publishEvent("socket.emitSocketId", {
    //                   //             socketId: socket?.socketId,
    //                   //             emitter: "chat-update",
    //                   //             payload: { ...result.toObject(), mode: 'chat-updated' }
    //                   //           });
    //                   //         }
    //                   //       });
    //                   //     }
    //                   //   }
    //                   // }

    //                 }
    //               }
    //             }
    //           }
    //         }

    //         if (event_type === "room_destroyed") {
    //           console.error("ChatRepository ~ prosodyEvents ~ event_type:", event_type, room);
    //           await MeetLogModel.findOneAndUpdate(
    //             { chatId: room, isActive: true },
    //             { isActive: false, endAt: new Date() })

    //           // let result = await ChatModel.findOneAndUpdate(
    //           //   { chatId: room },
    //           //   {
    //           //     $set: {
    //           //       meetMetadata: {
    //           //         onCall: false,
    //           //         startedAt: null,
    //           //         startedBy: null
    //           //       }
    //           //     }
    //           //   },
    //           //   { new: true }
    //           // );

    //           // if (result) {
    //           //   for (const rcId of result.users) {
    //           //     const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
    //           //     if (receiverSocketID) {
    //           //       receiverSocketID?.forEach((socket) => {
    //           //         if (socket?.socketId.length > 0) {
    //           //           NatsController.publishEvent("socket.emitSocketId", {
    //           //             socketId: socket?.socketId,
    //           //             emitter: "chat-update",
    //           //             payload: { ...result.toObject(), mode: 'chat-updated' }
    //           //           });
    //           //         }
    //           //       });
    //           //     }
    //           //   }
    //           // }
    //         }
    //       }
    //     }

    //     return;
    //   } catch (err) {
    //     console.error('ChatRepository ~ prosodyEvents - err:', { err: err, message: err?.message });
    //   }
    // }

    public static async saveVideoTranscription(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                let meetingId = doc?.meetingId;
                let fileUrl = doc?.fileUrl;

                await Meeting.findOneAndUpdate(
                    {
                        meetingId,
                    },
                    {
                        $set: {
                            fileUrl: fileUrl,
                        },
                    },
                    {
                        upsert: true,
                        returnDocument: "after",
                        lean: true,
                    },
                );

                resolve({
                    status: 200,
                    data: [],
                });
            } catch (error: any) {
                console.error("AuthRepository ~ getOnlineSocketId ~ error:", error);
                resolve({
                    status: 200,
                    data: [],
                });
            }
        });
    }

    public static async validateActiveConnection(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                // // handle user_activity
                // const activeSessions = await UserActivityModel.find({
                //   type: "session",
                //   leaveTimestamp: {
                //     $eq: null,
                //   },
                // }).exec();

                // if (activeSessions.length > 0) {
                //   // let counter = 0;
                //   for (const session of activeSessions) {
                //     if (!doc.activeId.includes(session.socketId)) {
                //       await AuthRepository.socketDisconnect({
                //         socketId: session.socketId,
                //       });
                //     }
                //   }
                // }
                // // handle user_activity

                // // flush queue
                // const activityQueue = await UserActivityQueueModel.find({})
                //   .sort({
                //     timestamp: 1,
                //   })
                //   .exec();

                // if (activityQueue.length > 0) {
                //   for (const queueDoc of activityQueue) {
                //     await UserActivityQueueModel.findByIdAndDelete(queueDoc._id).exec();
                //   }
                // }
                // // flush queue

                await UserActivityQueueModel.deleteMany({});

                const leaveTimestamp = moment.utc().toDate();

                await UserActivityModel.updateMany(
                    {
                        type: "session",
                        sessionType: { $in: ["device_online", "online"] },
                        leaveTimestamp: null,
                    },
                    [
                        {
                            $set: {
                                leaveTimestamp,
                                closureType: {
                                    $cond: [
                                        { $eq: ["$sessionType", "device_online"] },
                                        "device_offline",
                                        "offline",
                                    ],
                                },
                            },
                        },
                    ],
                );

                await UserSessionModel.updateMany(
                    {},
                    {
                        $set: {
                            socketId: [],
                            online: false,
                            webOnline: false,
                            mobileOnline: false,
                            desktopOnline: false,
                            onCall: false,
                            callId: null,
                            lastSeen: leaveTimestamp,
                        },
                    });

                resolve({
                    status: 200,
                    data: [],
                });
            } catch (error: any) {
                console.error("AuthRepository ~ getOnlineSocketId ~ error:", error);
                resolve({
                    status: 200,
                    data: [],
                });
            }
        });
    }

    public static async socketConnectQueue(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            console.log("AuthRepository ~ socketConnectQueue ~ doc ~ socketId:", doc?.socketId);
            if (doc?.userId && doc?.socketId && doc?.domain && doc?.companyUuid) {
                try {
                    await UserActivityQueueModel.create({
                        ...doc,
                        sessionType: "socket_connect",
                    });

                    sessionTask = true;
                } catch (error: any) {
                    console.error(
                        "AuthRepository ~ socketConnectQueue ~ error:",
                        error.message,
                    );
                }

                resolve({
                    status: 200,
                    data: [],
                });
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

    public static socketDisconnectQueue(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            console.log("AuthRepository ~ socketDisconnectQueue ~ doc ~ socketId:", doc?.socketId)
            if (doc.socketId) {
                try {
                    const currentTimestamp = moment.utc().toDate();

                    await UserActivityQueueModel.create({
                        ...doc,
                        sessionType: "socket_disconnect",
                        timestamp: currentTimestamp,
                    });

                    sessionTask = true;

                    resolve({
                        status: 200,
                        data: [],
                    });
                } catch (error: any) {
                    console.error(
                        "AuthRepository ~ socketDisconnectQueue ~ error:",
                        error,
                    );
                }

                resolve({
                    status: 200,
                    data: [],
                });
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

    public static socketConnect(doc: any) {
        return new Promise(async (resolve) => {
            try {
                if (doc?.userUuid && doc?.userId && doc?.socketId && doc?.domain) {
                    const joinTimestamp = moment.utc().toDate();
                    doc.joinTimestamp = joinTimestamp;
                    doc.leaveTimestamp = null;
                    doc.type = "session";

                    const rawDeviceType = doc?.data?.device_type ?? doc?.data?.[0]?.device_type ?? "browser";
                    const dataDeviceType: string = typeof rawDeviceType === "string" ? rawDeviceType.toLowerCase() : "browser";
                    const isWebDevice = dataDeviceType === "browser" || dataDeviceType === "web";
                    const isMobileDevice = dataDeviceType === "mobile";
                    const isDesktopDevice = dataDeviceType === "desktop";

                    // Check if a session with the UUID already exists
                    const existingSession = await UserSessionModel.findOne({
                        userUuid: doc?.userUuid,
                    });

                    if (existingSession) {
                        const updatedSession: any = await UserSessionModel.findOneAndUpdate(
                            {
                                userUuid: doc?.userUuid,
                            },
                            {
                                $set: {
                                    online: true,
                                    webOnline: isWebDevice
                                        ? true
                                        : Boolean(existingSession?.webOnline),
                                    mobileOnline: isMobileDevice
                                        ? true
                                        : Boolean(existingSession?.mobileOnline),
                                    desktopOnline: isDesktopDevice
                                        ? true
                                        : Boolean(existingSession?.desktopOnline),
                                    lastSeen: moment().utc().toDate(),
                                    deviceType: dataDeviceType || existingSession?.deviceType,
                                    // deviceToken: doc.device_token || existingSession.deviceToken,
                                    // deviceTokenVoip: doc.device_token_voip || existingSession.deviceTokenVoip,
                                },
                                $addToSet: {
                                    socketId: doc.socketId,
                                }, // Ensure socketId is added to the array
                            },
                            {
                                new: true,
                                upsert: false,
                            },
                        );

                        let activityItem: any = [];
                        let sessionType = "online";

                        if (updatedSession.socketId.length > 1) {
                            sessionType = "device_online";

                            const filterSocketId = existingSession.socketId;
                            const activityDocuments = await UserActivityModel.find({
                                socketId: {
                                    $in: filterSocketId,
                                },
                                type: "session",
                            });

                            if (activityDocuments.length > 0) {
                                activityItem = activityDocuments.map((doc) => {
                                    const activityDoc = doc.toObject();
                                    const data = activityDoc.data;
                                    return {
                                        sessionId: activityDoc.sessionId,
                                        data: Array.isArray(data) ? data[0] || {} : data || {},
                                    };
                                });
                            }
                        }

                        const existingActivity =
                            doc?.sessionId &&
                            (await UserActivityModel.findOne({
                                sessionId: doc.sessionId,
                                type: "session",
                            }));

                        if (existingActivity) {
                            const socketIds = Array.isArray(existingActivity.socketId)
                                ? existingActivity.socketId
                                : existingActivity.socketId
                                    ? [existingActivity.socketId]
                                    : [];
                            if (!socketIds.includes(doc.socketId)) {
                                socketIds.push(doc.socketId);
                            }
                            existingActivity.socketId = socketIds;
                            existingActivity.leaveTimestamp = null;
                            existingActivity.closureType = "";
                            await existingActivity.save();
                        } else {
                            await UserActivityModel.create({
                                ...doc,
                                socketId: [doc.socketId],
                                sessionType,
                                closureType: "",
                                activityItem,
                            });
                        }

                        NatsController.publishEvent("callcampaign.queue.agent.status", {
                            user_uuid: updatedSession.userUuid,
                            webOnline: updatedSession.webOnline,
                            mobileOnline: updatedSession.mobileOnline,
                            desktopOnline: updatedSession.desktopOnline,
                        });
                    } else {
                        const payloadData = {
                            userUuid: doc?.userUuid,
                            userId: doc?.userId,
                            companyUuid: doc?.companyUuid,
                            agencyUuid: doc?.agencyUuid,
                            siteId: doc?.siteId,
                            fullName: doc?.fullName,
                            email: doc?.email,
                            domain: doc?.domain,
                            extension: doc?.extension,
                            onCall: false,
                            online: true,
                            webOnline: isWebDevice,
                            mobileOnline: isMobileDevice,
                            desktopOnline: isDesktopDevice,
                            socketId: [doc.socketId],
                            lastCall: null,
                            lastSeen: moment().utc().toDate(),
                            callId: null,
                            deviceType: dataDeviceType || null,
                            // deviceToken: doc.device_token || null,
                            // deviceTokenVoip: doc.device_token_voip || null,
                            status: "online",
                        };

                        const updatedSession = await UserSessionModel.create(payloadData);

                        const existingActivity =
                            doc?.sessionId &&
                            (await UserActivityModel.findOne({
                                sessionId: doc.sessionId,
                                type: "session",
                            }));

                        if (existingActivity) {
                            const socketIds = Array.isArray(existingActivity.socketId)
                                ? existingActivity.socketId
                                : existingActivity.socketId
                                    ? [existingActivity.socketId]
                                    : [];
                            if (!socketIds.includes(doc.socketId)) {
                                socketIds.push(doc.socketId);
                            }
                            existingActivity.socketId = socketIds;
                            existingActivity.leaveTimestamp = null;
                            existingActivity.closureType = "";
                            await existingActivity.save();
                        } else {
                            await UserActivityModel.create({
                                ...doc,
                                socketId: [doc.socketId],
                                sessionType: "online",
                                closureType: "",
                                activityItem: [],
                            });
                        }

                        NatsController.publishEvent("callcampaign.queue.agent.status", {
                            user_uuid: updatedSession.userUuid,
                            webOnline: updatedSession.webOnline,
                            mobileOnline: updatedSession.mobileOnline,
                            desktopOnline: updatedSession.desktopOnline,
                        });
                    }

                    AuthRepository.userPresenceList({
                        domain: doc?.domain,
                        userId: doc?.userId,
                        emitEvent: true,
                    });

                    AuthRepository.userPresenceEmit({
                        domain: doc?.domain,
                        userId: doc?.userId,
                    });

                    // Unread Count All
                    const unreadResult =
                        await NotificationRepository.notificationUnreadCount({
                            uuid: doc?.userUuid,
                        });
                    const unreadCount = unreadResult.unread || 0;

                    // Unread Count SMS
                    const unreadResultSMS = await NotificationRepository.notificationUnreadCount({
                        uuid: doc?.userUuid,
                        type: "sms",
                    });
                    const unreadCountSMS = unreadResultSMS.unread || 0;
                    const omniSummary = await NotificationRepository.omniChannelUnreadSummary({
                        uuid: doc?.userUuid,
                    });
                    const unreadOmniCount = omniSummary.unreadOmniCount || 0;
                    const omniChannelCounts = omniSummary.omniChannelCounts || [];
                    const unreadResultTask = await NotificationRepository.notificationUnreadCount({
                        uuid: doc?.userUuid,
                        type: "calendar_task",
                    });
                    const unreadTaskCount = unreadResultTask.unread || 0;

                    const emitDoc = {
                        unread: unreadCount,
                        unreadSMS: unreadCountSMS,
                        unreadOmniCount: unreadOmniCount,
                        omniChannelCounts,
                        unreadTaskCount: unreadTaskCount,
                    };

                    NatsController.publishEvent("socket.emitSocketId", {
                        socketId: doc.socketId,
                        emitter: "notification-unread",
                        payload: emitDoc,
                    });

                    resolve({
                        status: 200,
                        data: [],
                    });
                } else {
                    resolve({
                        status: 422,
                        data: [{ msg: "Missing required fields." }],
                    });
                }
            } catch (error: any) {
                console.error("AuthRepository ~ socketConnect ~ error:", error.message);
                resolve({
                    status: 422,
                    data: [{ msg: error.message }],
                });
            }
        });
    }

    public static async socketDisconnect(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc.socketId) {
                try {
                    const leaveTimestamp = moment.utc().toDate();

                    await UserSessionModel.updateMany(
                        { socketId: doc.socketId },
                        {
                            $pull: {
                                socketId: doc.socketId
                            }
                        });

                    const activityDoc = await UserActivityModel.findOne({
                        socketId: doc.socketId,
                        type: "session",
                        leaveTimestamp: null,
                    }).exec();
                    // const activityDoc = await UserActivityModel.findOne({ socketId: doc.socketId, type: "session" }).exec();

                    if (activityDoc) {
                        const activitySocketIds = Array.isArray(activityDoc.socketId)
                            ? activityDoc.socketId
                            : activityDoc.socketId
                                ? [activityDoc.socketId]
                                : [];
                        const updatedActivitySocketIds = activitySocketIds.filter(
                            (id: any) => id !== doc.socketId,
                        );
                        const shouldCloseActivity = updatedActivitySocketIds.length === 0;
                        activityDoc.socketId = updatedActivitySocketIds;
                        activityDoc.leaveTimestamp = shouldCloseActivity ? leaveTimestamp : null;

                        // Query the user session based on the userId and the socketId
                        // const sessionDoc: any = await UserSessionModel.findOne({
                        //   userUuid: activityDoc.userUuid,
                        //   socketId: {
                        //     $in: [doc.socketId],
                        //   },
                        // }).exec();

                        const sessionDoc: any = await UserSessionModel.findOne({ userUuid: activityDoc.userUuid }).exec();

                        if (sessionDoc) {
                            const updatedId = sessionDoc.socketId.filter(
                                (id: any) => id !== doc.socketId,
                            );

                            sessionDoc.socketId = updatedId;
                            sessionDoc.online = updatedId.length > 0;
                            sessionDoc.onCall =
                                updatedId.length > 0 ? sessionDoc.onCall : false;
                            sessionDoc.callId =
                                updatedId.length > 0 ? sessionDoc.callId : null;

                            // If other socketIds are present, update user activity
                            let closureType = shouldCloseActivity ? "offline" : "";
                            let activityItem = activityDoc.activityItem;

                            if (sessionDoc.socketId.length > 0) {
                                const filterSocketId = sessionDoc.socketId;
                                const activityDocuments = await UserActivityModel.find({
                                    socketId: {
                                        $in: filterSocketId,
                                    },
                                    type: "session",
                                }).exec();

                                if (activityDocuments.length > 0) {
                                    sessionDoc.webOnline = activityDocuments.some(
                                        (item) => item?.data?.device_type === "browser",
                                    );
                                    sessionDoc.mobileOnline = activityDocuments.some(
                                        (item) => item?.data?.device_type === "mobile",
                                    );
                                    sessionDoc.desktopOnline = activityDocuments.some(
                                        (item) => item?.data?.device_type === "desktop",
                                    );

                                    activityItem = activityDocuments.map((doc) => {
                                        const activityDoc = doc.toObject();
                                        const data = activityDoc.data;
                                        return {
                                            sessionId: activityDoc.sessionId,
                                            data: Array.isArray(data) ? data[0] || {} : data || {},
                                        };
                                    });
                                }

                                closureType = shouldCloseActivity ? "device_offline" : "";
                            } else {
                                sessionDoc.webOnline = false;
                                sessionDoc.mobileOnline = false;
                                sessionDoc.desktopOnline = false;
                                // sessionDoc.status = 'busy';
                                sessionDoc.online = false;
                            }

                            const plainActivityDoc = activityDoc.toObject();

                            // Update the user_activity document
                            await UserActivityModel.findByIdAndUpdate(activityDoc._id, {
                                ...plainActivityDoc,
                                socketId: updatedActivitySocketIds,
                                leaveTimestamp: shouldCloseActivity ? leaveTimestamp : null,
                                activityItem,
                                closureType,
                            });

                            // Update the user_session document
                            await UserSessionModel.findByIdAndUpdate(
                                sessionDoc._id,
                                sessionDoc,
                            );

                            AuthRepository.userPresenceEmit({
                                domain: sessionDoc?.domain,
                                userId: sessionDoc?.userId,
                            });

                            NatsController.publishEvent("callcampaign.queue.agent.status", {
                                user_uuid: sessionDoc.userUuid,
                                webOnline: sessionDoc.webOnline,
                                mobileOnline: sessionDoc.mobileOnline,
                                desktopOnline: sessionDoc.desktopOnline,
                            });
                        } else {
                            // Handle case where no sessionDoc is found
                            const joinTimestamp = activityDoc.joinTimestamp;
                            const currentTimestamp = moment.utc().toDate();
                            const endTimestamp = moment
                                .utc(joinTimestamp)
                                .endOf("day")
                                .toDate();
                            const finalLeaveTimestamp =
                                endTimestamp < currentTimestamp
                                    ? endTimestamp
                                    : currentTimestamp;

                            const plainActivityDoc = activityDoc.toObject();

                            await UserActivityModel.findByIdAndUpdate(activityDoc._id, {
                                ...plainActivityDoc,
                                socketId: updatedActivitySocketIds,
                                leaveTimestamp: shouldCloseActivity
                                    ? finalLeaveTimestamp
                                    : null,
                                closureType: shouldCloseActivity ? "offline" : "",
                            });
                        }

                        // Emit user presence event
                        // await AuthRepository.userPresenceList({
                        //   domain: activityDoc.domain,
                        //   emitEvent: true,
                        // });
                    }
                } catch (error: any) {
                    console.error("AuthRepository ~ socketDisconnect ~ error:", error);
                }

                resolve({
                    status: 200,
                    data: [],
                });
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

    // public static async userActivityList(doc: any): Promise<any> {
    //     return new Promise(async (resolve) => {
    //         if (doc?.userId && doc?.domain && doc?.timezone && doc?.interval && doc?.start && doc?.end) {
    //             console.error("AuthRepository ~ userActivityList ~ doc:", doc);
    //             const listData = [];
    //             const onlineDuration = [];
    //             const callDuration = [];
    //             const timestamps = [];
    //             let startDate: any, endDate: any;
    //             let callActivity = true,
    //                 sessionActivity = true;
    //             let typeFilter = [
    //                 "call",
    //                 "session",
    //                 "voicemail",
    //                 "voicemailgroup",
    //                 "misscall",
    //                 "missedcall",
    //             ];

    //             if (doc.activity) {
    //                 if (doc.activity === "call") {
    //                     callActivity = true;
    //                     sessionActivity = false;

    //                     typeFilter = [
    //                         "call",
    //                         "voicemail",
    //                         "voicemailgroup",
    //                         "misscall",
    //                         "missedcall",
    //                     ];
    //                 }
    //                 if (doc.activity === "session") {
    //                     callActivity = false;
    //                     sessionActivity = true;

    //                     typeFilter = ["session"];
    //                 }
    //             }

    //             if (doc.interval === "custom") {
    //                 startDate = moment.utc(doc.startDate).startOf("day");
    //                 endDate = moment.utc(doc.endDate).endOf("day");
    //             } else {
    //                 let subtractDays = 0;

    //                 if (doc.interval === "day") {
    //                     subtractDays = 0;
    //                 } else if (doc.interval === "week") {
    //                     subtractDays = 6;
    //                 } else if (doc.interval === "month") {
    //                     subtractDays = 29;
    //                 }

    //                 startDate = moment.utc().subtract(subtractDays, "days").startOf("day");
    //                 endDate = moment.utc().endOf("day");
    //             }

    //             let currentDate = startDate.clone();
    //             let currentTimestamp = moment.utc().valueOf();

    //             while (currentDate.isSameOrBefore(endDate, "day")) {
    //                 const startTimestamp = moment.tz(`${currentDate.format("YYYY-MM-DD")} ${doc.start}`, "YYYY-MM-DD hh:mm A", doc.timezone).utc().valueOf();
    //                 const endTimestamp = moment.tz(`${currentDate.format("YYYY-MM-DD")} ${doc.end}`, "YYYY-MM-DD hh:mm A", doc.timezone).utc().valueOf();

    //                 const localStartDateTime = moment.tz(startTimestamp, doc.timezone).format("YYYY-MM-DD HH:mm:ss");
    //                 const localEndDateTime = moment.tz(endTimestamp, doc.timezone).format("YYYY-MM-DD HH:mm:ss");

    //                 timestamps.push({
    //                     startTimestamp,
    //                     localStartDateTime,
    //                     endTimestamp,
    //                     localEndDateTime,
    //                 });
    //                 currentDate.add(1, "day");
    //             }

    //             console.error("AuthRepository ~ userActivityList ~ timestamps:", timestamps);

    //             for (const { startTimestamp, localStartDateTime, endTimestamp, localEndDateTime } of timestamps) {
    //                 console.error("AuthRepository ~ userActivityList ~ timestamps Check Enter");
    //                 const activityArray = [];

    //                 // Mongoose query to filter the activity types based on typeFilter
    //                 const activityDocuments = await UserActivityModel.find(
    //                     {
    //                         userId: doc.userId,
    //                         type: {
    //                             $in: typeFilter
    //                         },
    //                         $or: [{
    //                             joinTimestamp: {
    //                                 $gte: startTimestamp,
    //                                 $lte: endTimestamp
    //                             }
    //                         },
    //                         {
    //                             leaveTimestamp: {
    //                                 $gte: startTimestamp,
    //                                 $lte: endTimestamp
    //                             }
    //                         }]
    //                     }
    //                 ).exec();

    //                 console.error("AuthRepository ~ userActivityList ~ activityDocuments:", activityDocuments);

    //                 const sessionIdArray = [];
    //                 const callIdArray = [];
    //                 const sessionArray = [];

    //                 for (const activityDoc of activityDocuments) {
    //                     console.error("AuthRepository ~ userActivityList ~ activityDoc:", activityDoc);
    //                     if (activityDoc.type === "session") {
    //                         let onlineTimestamp: number = 0;
    //                         let offlineTimestamp: number = 0;

    //                         sessionIdArray.push(activityDoc.socketId);

    //                         if (activityDoc.sessionType === "online" || activityDoc.sessionType === "device_online") {
    //                             const rowActivity = activityDoc.sessionType;

    //                             const updatedActivityItem = activityDoc.activityItem && rowActivity === "online" ? activityDoc.activityItem.map((val) => {
    //                                 const subActivity = val.joinTimestamp && val.leaveTimestamp ? "device_offline" : "device_online";
    //                                 const subTimestamp = subActivity === "device_online" ? val.joinTimestamp : val.leaveTimestamp;

    //                                 if (activityDoc.joinTimestamp > subTimestamp) {
    //                                     return {
    //                                         data: val.data,
    //                                         activity: subActivity,
    //                                         timestamp: subTimestamp,
    //                                     };
    //                                 } else {
    //                                     return null;
    //                                 }
    //                             }).filter(Boolean) : [];

    //                             if (rowActivity === "online") {
    //                                 onlineTimestamp = activityDoc.joinTimestamp;

    //                                 sessionArray.push({
    //                                     onlineTimestamp,
    //                                     offlineTimestamp: null,
    //                                 });
    //                             }

    //                             if (activityDoc.joinTimestamp >= startTimestamp) {
    //                                 const activityObject = {
    //                                     id: activityDoc._id,
    //                                     activity: rowActivity,
    //                                     timestamp: activityDoc.joinTimestamp,
    //                                     data: activityDoc.data || {},
    //                                     activityItem: updatedActivityItem,
    //                                 };

    //                                 activityArray.push(activityObject);
    //                             }
    //                         }

    //                         if (activityDoc.closureType === "offline" || activityDoc.closureType === "device_offline") {
    //                             const rowActivity = activityDoc.closureType;

    //                             const updatedActivityItem = activityDoc.activityItem && rowActivity === "offline" ? activityDoc.activityItem.map((val) => {
    //                                 const subActivity = val.joinTimestamp && val.leaveTimestamp ? "device_offline" : "device_online";
    //                                 const subTimestamp = subActivity === "device_online" ? val.joinTimestamp : val.leaveTimestamp;

    //                                 if (activityDoc.leaveTimestamp > subTimestamp) {
    //                                     return {
    //                                         data: val.data,
    //                                         activity: subActivity,
    //                                         timestamp: subTimestamp,
    //                                     };
    //                                 } else {
    //                                     return null;
    //                                 }
    //                             }).filter(Boolean) : [];

    //                             if (rowActivity === "offline") {
    //                                 offlineTimestamp = activityDoc.leaveTimestamp;

    //                                 if (sessionArray.length > 0) {
    //                                     const lastItem = sessionArray[sessionArray.length - 1];

    //                                     sessionArray[sessionArray.length - 1] = {
    //                                         ...lastItem,
    //                                         offlineTimestamp,
    //                                     };
    //                                 } else {
    //                                     sessionArray.push({
    //                                         onlineTimestamp: null,
    //                                         offlineTimestamp,
    //                                     });
    //                                 }
    //                             }

    //                             if (activityDoc.leaveTimestamp <= endTimestamp) {
    //                                 const activityObject = {
    //                                     id: activityDoc._id,
    //                                     activity: rowActivity,
    //                                     timestamp: activityDoc.leaveTimestamp,
    //                                     data: activityDoc.data || {},
    //                                     activityItem: updatedActivityItem,
    //                                 };

    //                                 activityArray.push(activityObject);
    //                             }
    //                         }
    //                     } else if (activityDoc.type === "call") {
    //                         let callStartTimestamp: number = 0;
    //                         let callEndTimestamp: number = 0;
    //                         callIdArray.push(activityDoc._id);

    //                         if (activityDoc.joinTimestamp) {
    //                             const data = activityDoc?.data.find((val: { State: string }) => val.State === "confirmed");

    //                             callStartTimestamp = activityDoc.joinTimestamp;

    //                             if (activityDoc.joinTimestamp >= startTimestamp) {
    //                                 activityArray.push({
    //                                     activity: "call_start",
    //                                     id: activityDoc._id,
    //                                     timestamp: activityDoc.joinTimestamp,
    //                                     data: data || {},
    //                                     activityItem: [],
    //                                 });
    //                             }
    //                         }

    //                         if (activityDoc.leaveTimestamp) {
    //                             const data = activityDoc?.data.find((val: { State: string }) => val.State === "ended");

    //                             callEndTimestamp = activityDoc.leaveTimestamp;

    //                             if (activityDoc.leaveTimestamp <= endTimestamp) {
    //                                 activityArray.push({
    //                                     activity: "call_end",
    //                                     id: activityDoc._id,
    //                                     timestamp: activityDoc.leaveTimestamp,
    //                                     data: data || {},
    //                                     activityItem: [],
    //                                 });
    //                             }
    //                         }

    //                         if (callStartTimestamp && !callEndTimestamp) {
    //                             callEndTimestamp = moment.utc().valueOf();
    //                         }

    //                         if (callStartTimestamp && callEndTimestamp) {
    //                             if (callStartTimestamp < startTimestamp) {
    //                                 callStartTimestamp = startTimestamp;
    //                             }

    //                             if (callEndTimestamp > endTimestamp) {
    //                                 callEndTimestamp = endTimestamp;
    //                             }

    //                             const callTime = Math.floor((callEndTimestamp - callStartTimestamp) / 1000);
    //                             callDuration.push(callTime);
    //                         }
    //                     } else {
    //                         const activityObject = {
    //                             activity: activityDoc.type,
    //                             id: activityDoc._id,
    //                             timestamp: activityDoc.joinTimestamp,
    //                             data: activityDoc.data || {},
    //                             activityItem: [],
    //                         };

    //                         activityArray.push(activityObject);
    //                     }
    //                 }

    //                 activityArray.sort((a, b) => a.timestamp - b.timestamp);

    //                 const listObject = {
    //                     userId: doc.userId,
    //                     domain: doc.domain,
    //                     startTimestamp,
    //                     localStartDateTime,
    //                     endTimestamp,
    //                     localEndDateTime,
    //                     activity: activityArray,
    //                 };

    //                 for (const sessionRec of sessionArray) {
    //                     let onlineTimestamp = sessionRec.onlineTimestamp || startTimestamp;
    //                     let offlineTimestamp =
    //                         sessionRec.offlineTimestamp ||
    //                         (endTimestamp > currentTimestamp ?
    //                             currentTimestamp :
    //                             endTimestamp);

    //                     if (onlineTimestamp && offlineTimestamp) {
    //                         if (onlineTimestamp < startTimestamp) {
    //                             onlineTimestamp = startTimestamp;
    //                         }

    //                         if (offlineTimestamp > endTimestamp) {
    //                             offlineTimestamp = endTimestamp;
    //                         }

    //                         const sessionTime = Math.floor((offlineTimestamp - onlineTimestamp) / 1000);
    //                         onlineDuration.push(sessionTime);
    //                     }
    //                 }

    //                 listData.push(listObject);
    //             }

    //             resolve({
    //                 activity: listData,
    //                 onlineDuration,
    //                 callDuration,
    //             });
    //         } else {
    //             resolve({
    //                 status: 422,
    //                 data: [{
    //                     msg: "Missing required fields."
    //                 }],
    //             });
    //         }
    //     });
    // }

    public static async userActivityListNew(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (
                doc.userId &&
                doc.domain &&
                doc.timezone &&
                doc.interval &&
                doc.start &&
                doc.end
            ) {
                const listData = [];
                const onlineDuration = [];
                const callDuration = [];
                const timestamps = [];

                let callActivity = true;
                let sessionActivity = true;

                let typeFilter = [
                    "call",
                    "session",
                    "voicemail",
                    "voicemailgroup",
                    "misscall",
                    "missedcall",
                ];

                if (doc.activity === "call") {
                    callActivity = true;
                    sessionActivity = false;
                    typeFilter = [
                        "call",
                        "voicemail",
                        "voicemailgroup",
                        "misscall",
                        "missedcall",
                    ];
                } else if (doc.activity === "session") {
                    callActivity = false;
                    sessionActivity = true;
                    typeFilter = ["session"];
                }

                // Calculate startDate and endDate
                let startDate, endDate;
                if (doc.interval === "custom") {
                    startDate = moment.utc(doc.startDate).startOf("day");
                    endDate = moment.utc(doc.endDate).endOf("day");
                } else {
                    const daysMap: any = {
                        day: 0,
                        week: 6,
                        month: 29,
                    };
                    startDate = moment
                        .utc()
                        .subtract(daysMap[doc.interval] || 0, "days")
                        .startOf("day");
                    endDate = moment.utc().endOf("day");
                }

                // const currentTimestamp = moment.utc().valueOf();
                const currentTimestamp = moment.utc().toDate();
                let currentDate = startDate.clone();

                while (currentDate.isSameOrBefore(endDate, "day")) {
                    // const startTimestamp = moment.tz(`${currentDate.format("YYYY-MM-DD")} ${doc.start}`, "YYYY-MM-DD hh:mm A",  doc.timezone).utc().valueOf();
                    // const endTimestamp = moment.tz(`${currentDate.format("YYYY-MM-DD")} ${doc.end}`, "YYYY-MM-DD hh:mm A", doc.timezone).utc().valueOf();
                    const startTimestamp = moment
                        .tz(
                            `${currentDate.format("YYYY-MM-DD")} ${doc.start}`,
                            "YYYY-MM-DD hh:mm A",
                            doc.timezone,
                        )
                        .utc()
                        .toDate();
                    const endTimestamp = moment
                        .tz(
                            `${currentDate.format("YYYY-MM-DD")} ${doc.end}`,
                            "YYYY-MM-DD hh:mm A",
                            doc.timezone,
                        )
                        .utc()
                        .toDate();

                    const localStartDatetime = moment
                        .tz(startTimestamp, doc.timezone)
                        .format("YYYY-MM-DD HH:mm:ss");
                    const localEndDatetime = moment
                        .tz(endTimestamp, doc.timezone)
                        .format("YYYY-MM-DD HH:mm:ss");

                    timestamps.push({
                        startTimestamp,
                        endTimestamp,
                        localStartDatetime,
                        localEndDatetime,
                    });
                    currentDate.add(1, "day");
                }

                for (const {
                    startTimestamp,
                    endTimestamp,
                    localStartDatetime,
                    localEndDatetime,
                } of timestamps) {
                    const activityArray = [];

                    const activities = await UserActivityModel.find({
                        userUuid: doc.userId,
                        domain: doc.domain,
                        type: {
                            $in: typeFilter,
                        },
                        $or: [
                            {
                                joinTimestamp: {
                                    $gte: startTimestamp,
                                    $lte: endTimestamp,
                                },
                            },
                            {
                                leaveTimestamp: {
                                    $gte: startTimestamp,
                                    $lte: endTimestamp,
                                },
                            },
                        ],
                    });

                    const sessionArray = [];
                    const callIdArray = [];

                    for (const activity of activities) {
                        // Session activity handling
                        if (activity.type === "session") {
                            let updatedActivityItem = [];

                            if (
                                (activity.sessionType === "online" &&
                                    activity.joinTimestamp >= startTimestamp) ||
                                (activity.activityItem &&
                                    activity.sessionType === "device_online" &&
                                    activity.joinTimestamp >= startTimestamp)
                            ) {
                                updatedActivityItem = activity.activityItem
                                    .map((val: any) => {
                                        const itemData = val?.data ?? val;
                                        const subActivity =
                                            val.joinTimestamp && val.leaveTimestamp
                                                ? "device_offline"
                                                : "device_online";
                                        const subTimestamp =
                                            subActivity === "device_online"
                                                ? val.joinTimestamp || activity.joinTimestamp
                                                : val.leaveTimestamp;
                                        if (activity.joinTimestamp > subTimestamp) {
                                            return {
                                                sessionId: val.sessionId,
                                                data: itemData,
                                                activity: subActivity,
                                                timestamp: subTimestamp,
                                            };
                                        }
                                        return null;
                                    })
                                    .filter(Boolean);

                                activityArray.push({
                                    id: activity._id,
                                    activity: "online",
                                    timestamp: activity.joinTimestamp,
                                    data: activity.data || {},
                                    activityItem: updatedActivityItem,
                                });

                                sessionArray.push({
                                    onlineTimestamp: activity.joinTimestamp,
                                    offlineTimestamp: null,
                                });
                            }

                            if (
                                (activity.closureType === "offline" &&
                                    activity.leaveTimestamp <= endTimestamp) ||
                                (activity.activityItem &&
                                    activity.closureType === "device_offline" &&
                                    activity.leaveTimestamp <= endTimestamp)
                            ) {
                                updatedActivityItem = activity.activityItem
                                    .map((val: any) => {
                                        const itemData = val?.data ?? val;
                                        const subActivity =
                                            val.joinTimestamp && val.leaveTimestamp
                                                ? "device_offline"
                                                : "device_online";
                                        const subTimestamp =
                                            subActivity === "device_online"
                                                ? val.joinTimestamp
                                                : val.leaveTimestamp || activity.leaveTimestamp;
                                        if (activity.leaveTimestamp > subTimestamp) {
                                            return {
                                                sessionId: val.sessionId,
                                                data: itemData,
                                                activity: subActivity,
                                                timestamp: subTimestamp,
                                            };
                                        }
                                        return null;
                                    })
                                    .filter(Boolean);

                                activityArray.push({
                                    id: activity._id,
                                    activity: "offline",
                                    timestamp: activity.leaveTimestamp,
                                    data: activity.data || {},
                                    activityItem: updatedActivityItem,
                                });

                                if (sessionArray.length) {
                                    sessionArray[sessionArray.length - 1].offlineTimestamp =
                                        activity.leaveTimestamp;
                                } else {
                                    sessionArray.push({
                                        onlineTimestamp: null,
                                        offlineTimestamp: activity.leaveTimestamp,
                                    });
                                }
                            }
                        } else if (activity.type === "call") {
                            if (activity.joinTimestamp >= startTimestamp) {
                                activityArray.push({
                                    id: activity._id,
                                    activity: "call_start",
                                    timestamp: activity.joinTimestamp,
                                    data:
                                        activity.data?.find(
                                            (d: any) =>
                                                d.State === "confirmed" || d.type === "call-answered",
                                        ) ||
                                        activity.data?.[0] ||
                                        {},
                                    activityItem: [],
                                });
                            }

                            if (activity.leaveTimestamp <= endTimestamp) {
                                activityArray.push({
                                    id: activity._id,
                                    activity: "call_end",
                                    timestamp: activity.leaveTimestamp,
                                    data:
                                        activity.data?.find(
                                            (d: any) => d.State === "ended" || d.type === "call-end",
                                        ) ||
                                        activity.data?.[activity.data.length - 1] ||
                                        {},
                                    activityItem: [],
                                });
                            }

                            const start = Math.max(
                                moment(activity.joinTimestamp).valueOf() || 0,
                                moment(startTimestamp).valueOf(),
                            );
                            const end = Math.min(
                                moment(activity.leaveTimestamp).valueOf() ||
                                moment(currentTimestamp).valueOf(),
                                moment(endTimestamp).valueOf(),
                            );
                            callDuration.push(Math.floor((end - start) / 1000));

                            callIdArray.push(activity._id);
                        } else {
                            activityArray.push({
                                id: activity._id,
                                activity: activity.type,
                                timestamp: activity.joinTimestamp,
                                data: activity.data || {},
                                activityItem: [],
                            });
                        }
                    }

                    // Handle overlapping session before startTimestamp
                    if (sessionActivity) {
                        const sessionBefore = await UserActivityModel.findOne({
                            userUuid: doc.userId,
                            type: "session",
                            joinTimestamp: {
                                $lt: startTimestamp,
                            },
                            $or: [
                                {
                                    leaveTimestamp: null,
                                },
                                {
                                    leaveTimestamp: {
                                        $gt: startTimestamp,
                                    },
                                },
                            ],
                        }).sort({
                            joinTimestamp: -1,
                        });

                        if (sessionBefore) {
                            const sessionTime = Math.floor(
                                (Math.min(
                                    moment(sessionBefore.leaveTimestamp).valueOf() ||
                                    moment(currentTimestamp).valueOf(),
                                    moment(endTimestamp).valueOf(),
                                ) -
                                    Math.max(
                                        moment(sessionBefore.joinTimestamp).valueOf(),
                                        moment(startTimestamp).valueOf(),
                                    )) /
                                1000,
                            );
                            onlineDuration.push(sessionTime);
                        }
                    }

                    // Handle overlapping call before startTimestamp
                    if (callActivity) {
                        const callBefore = await UserActivityModel.findOne({
                            userUuid: doc.userId,
                            type: "call",
                            joinTimestamp: {
                                $lt: startTimestamp,
                            },
                            $or: [
                                {
                                    leaveTimestamp: null,
                                },
                                {
                                    leaveTimestamp: {
                                        $gt: startTimestamp,
                                    },
                                },
                            ],
                        }).sort({
                            joinTimestamp: -1,
                        });

                        if (
                            callBefore &&
                            !callIdArray.includes(callBefore._id.toString())
                        ) {
                            const callTime = Math.floor(
                                (Math.min(
                                    moment(callBefore.leaveTimestamp).valueOf() ||
                                    moment(currentTimestamp).valueOf(),
                                    moment(endTimestamp).valueOf(),
                                ) -
                                    Math.max(
                                        moment(callBefore.joinTimestamp).valueOf(),
                                        moment(startTimestamp).valueOf(),
                                    )) /
                                1000,
                            );
                            callDuration.push(callTime);
                        }
                    }

                    // Calculate session time
                    for (const session of sessionArray) {
                        const start = Math.max(
                            moment(session.onlineTimestamp).valueOf() ||
                            moment(startTimestamp).valueOf(),
                            moment(startTimestamp).valueOf(),
                        );
                        const end = Math.min(
                            moment(session.offlineTimestamp).valueOf() ||
                            moment(endTimestamp).valueOf(),
                            moment(endTimestamp).valueOf(),
                        );
                        onlineDuration.push(Math.floor((end - start) / 1000));
                    }

                    // Sort activities by timestamp
                    activityArray.sort((a: any, b: any) => a.timestamp - b.timestamp);

                    const updatedActivityArray = activityArray.map((item) => ({
                        ...item,
                        timestamp: moment.utc(item.timestamp).tz(doc.timezone).format(),
                        activityItem: item.activityItem?.map((sub: any) => ({
                            ...sub,
                            timestamp: moment.utc(sub.timestamp).tz(doc.timezone).format(),
                        })),
                    }));

                    listData.push({
                        userId: doc.userId,
                        domain: doc.domain,
                        startTimestamp,
                        endTimestamp,
                        localStartDatetime,
                        localEndDatetime,
                        activity: updatedActivityArray,
                    });
                }

                const hourDiff = moment
                    .duration(
                        moment(doc.end, "hh:mm A").diff(moment(doc.start, "hh:mm A")),
                    )
                    .asHours();
                const onlineDurationSum = await AuthRepository.arraySum(onlineDuration);
                const onlinePercentage = await AuthRepository.calculateOnlinePercentage(
                    listData.length,
                    hourDiff,
                    onlineDurationSum,
                );
                const callDurationSum = await AuthRepository.arraySum(callDuration);
                const callDurations =
                    await AuthRepository.calculateCallDuration(callDurationSum);

                resolve({
                    status: 200,
                    filter: {
                        interval: doc.interval,
                        startDate: moment(listData.at(0)?.localStartDatetime).format(
                            "YYYY-MM-DD",
                        ),
                        startTime: moment(listData.at(0)?.localStartDatetime).format(
                            "hh:mm A",
                        ),
                        endDate: moment(listData.at(-1)?.localEndDatetime).format(
                            "YYYY-MM-DD",
                        ),
                        endTime: moment(listData.at(-1)?.localEndDatetime).format(
                            "hh:mm A",
                        ),
                    },
                    online_percentage: onlinePercentage,
                    call_duration: callDurations,
                    data: listData,
                });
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

    public static calculateOnlinePercentage(days: any, hours: any, seconds: any) {
        return new Promise((resolve) => {
            const totalWorkingHours = days * hours;
            const totalLoginTimeSeconds = seconds;
            const totalLoginTimeHours = totalLoginTimeSeconds / 3600;

            const loginPercentage = (
                (totalLoginTimeHours / totalWorkingHours) *
                100
            ).toFixed(2);

            resolve(loginPercentage);
        });
    }

    public static arraySum(array: any) {
        return new Promise((resolve) => {
            const result = array.reduce(
                (sum: any, currentValue: any) => sum + currentValue,
                0,
            );
            resolve(result);
        });
    }

    public static calculateCallDuration(seconds: any) {
        return new Promise((resolve) => {
            const hours = Math.floor(seconds / 3600);
            const minutes = Math.floor((seconds % 3600) / 60);
            const callDuration = `${hours.toString().padStart(2, "0")}h:${minutes.toString().padStart(2, "0")}m`;

            resolve(callDuration);
        });
    }

    public static async userPresenceList(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                if (doc?.domain && typeof doc?.emitEvent === "boolean") {
                    const listData = [];
                    const socketData = [];

                    const sessionDocuments = await UserSessionModel.find({
                        domain: doc?.domain,
                    }).exec();
                    if (sessionDocuments.length > 0) {
                        for (const sessionDoc of sessionDocuments) {
                            const activityDocuments = await UserActivityModel.find(
                                sessionDoc.socketId?.length ? {
                                    socketId: sessionDoc.socketId,
                                } : { _id: null },
                                {
                                    data: 1,
                                    joinTimestamp: 1,
                                    _id: 0,
                                },
                            ).lean();

                            const sessions = activityDocuments.flatMap((doc) =>
                                doc.data.map((d: any) => ({
                                    ...d,
                                    joinTimestamp: doc.joinTimestamp,
                                })),
                            );

                            listData.push({
                                userId: sessionDoc.userId,
                                onCall: sessionDoc.onCall,
                                online: sessionDoc.online,
                                status: sessionDoc.status || "",
                                timeObj: sessionDoc.timeObj || {
                                    socket_status: sessionDoc.status,
                                    holiday_start_date: null,
                                    holiday_end_date: null,
                                },
                                sessions,
                            });

                            // Merge socket IDs from all sessions
                            socketData.push(...sessionDoc.socketId);
                        }
                    }

                    // If emitEvent is true, send out the event for each socket ID
                    if (doc.emitEvent) {
                        if (doc?.userId) {
                            NatsController.publishEvent("socket.emitRoom", {
                                socketId: `${doc?.userId}${doc?.domain}`,
                                emitter: "user-presence-list",
                                payload: listData,
                            });
                        } else {
                            NatsController.publishEvent("socket.emitSocketId", {
                                socketId: socketData,
                                emitter: "user-presence-list",
                                payload: listData,
                            });
                        }
                    }

                    resolve({
                        status: 200,
                        data: listData,
                    });
                } else {
                    resolve({
                        status: 422,
                        data: [{ msg: "Missing required fields." }],
                    });
                }
            } catch (error: any) {
                console.error("userPresenceList ~ error:", error);
                resolve({
                    status: 500,
                    data: [{ msg: "Internal server error." }],
                });
            }
        });
    }

    public static async userPresenceEmit(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                if (doc?.domain && doc?.userId) {
                    const sessionDocument = await UserSessionModel.findOne({
                        domain: doc?.domain,
                        userId: doc?.userId,
                    }).exec();

                    if (sessionDocument) {
                        const activityDocuments = await UserActivityModel.find(
                            sessionDocument.socketId?.length ? {
                                socketId: sessionDocument.socketId,
                            } : { _id: null },
                            {
                                data: 1,
                                joinTimestamp: 1,
                                _id: 0,
                            },
                        ).lean();

                        const sessions = activityDocuments.flatMap((doc) =>
                            doc.data.map((d: any) => ({
                                ...d,
                                joinTimestamp: doc.joinTimestamp,
                            })),
                        );

                        const emitPayload = {
                            userId: sessionDocument.userId,
                            onCall: sessionDocument.onCall,
                            online: sessionDocument.online,
                            status: sessionDocument.status || "",
                            timeObj: sessionDocument.timeObj || {
                                socket_status: sessionDocument.status,
                                holiday_start_date: null,
                                holiday_end_date: null,
                            },
                            sessions,
                        };

                        NatsController.publishEvent("socket.emitRoom", {
                            socketId: doc?.domain,
                            emitter: "user-presence-update",
                            payload: emitPayload,
                        });
                    }

                    resolve({
                        status: 200,
                        data: [],
                    });
                } else {
                    resolve({
                        status: 422,
                        data: [{ msg: "Missing required fields." }],
                    });
                }
            } catch (error: any) {
                console.error("userPresenceEmit ~ error:", error);
                resolve({
                    status: 500,
                    data: [{ msg: "Internal server error." }],
                });
            }
        });
    }

    public static userPresenceUpdate(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                if (doc?.domain && doc?.userId && doc?.status) {
                    const sessionDocument = await UserSessionModel.findOne({
                        userId: doc.userId,
                        domain: doc.domain,
                    }).exec();

                    if (sessionDocument) {
                        // Update the status and timeObj fields
                        sessionDocument.status = doc.status;
                        sessionDocument.onCall = doc.onCall;
                        sessionDocument.timeObj = doc.timeObj || {
                            socket_status: sessionDocument.status,
                            holiday_start_date: null,
                            holiday_end_date: null,
                        };

                        // Save the updated document
                        await sessionDocument.save();

                        AuthRepository.userPresenceEmit({
                            domain: doc?.domain,
                            userId: doc?.userId,
                        });

                        resolve({
                            status: 200,
                            data: [],
                        });
                    } else {
                        resolve({
                            status: 422,
                            data: [{ msg: "UserId not found." }],
                        });
                    }
                } else {
                    resolve({
                        status: 422,
                        data: [{ msg: "Missing required fields." }],
                    });
                }
            } catch (error) {
                console.error("userPresenceUpdate ~ error:", error);
                resolve({
                    status: 500,
                    data: [{ msg: "Internal server error." }],
                });
            }
        });
    }

    public static userMeetStatusUpdate(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                if (doc?.userUuid && typeof doc.onCall === "boolean") {
                    const sessionDocument = await UserSessionModel.findOne({
                        userUuid: doc?.userUuid,
                    }).exec();

                    if (sessionDocument) {
                        sessionDocument.onCall = doc?.onCall;
                        await sessionDocument.save();

                        AuthRepository.userPresenceEmit({
                            domain: sessionDocument?.domain,
                            userId: sessionDocument?.userId,
                        });

                        resolve({
                            status: 200,
                            data: [],
                        });
                    } else {
                        resolve({
                            status: 422,
                            data: [{ msg: "userUuid not found." }],
                        });
                    }
                } else {
                    resolve({
                        status: 422,
                        data: [{ msg: "Missing required fields." }],
                    });
                }
            } catch (error) {
                console.error("userMeetStatusUpdate ~ error:", error);
                resolve({
                    status: 500,
                    data: [{ msg: "Internal server error." }],
                });
            }
        });
    }

    public static departmentActivityList(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (
                doc?.user &&
                Array.isArray(doc?.user) &&
                doc?.timezone &&
                doc?.interval &&
                doc?.start &&
                doc?.end
            ) {
                const filterUserId = doc.user.map((item: any) => item.userId);
                const listData: any = [];
                const timestamps = [];
                let startDate: any, endDate: any;

                if (doc.interval === "custom") {
                    startDate = moment.utc(doc?.startDate).startOf("day");
                    endDate = moment.utc(doc?.endDate).endOf("day");
                } else {
                    let subtractDays = 0;

                    if (doc.interval === "day") {
                        subtractDays = 0;
                    } else if (doc.interval === "week") {
                        subtractDays = 6;
                    } else if (doc.interval === "month") {
                        subtractDays = 29;
                    }

                    startDate = moment
                        .utc()
                        .subtract(subtractDays, "days")
                        .startOf("day");
                    endDate = moment.utc().endOf("day");
                }

                let currentDate = startDate.clone();

                while (currentDate.isSameOrBefore(endDate, "day")) {
                    const startTimestamp = moment
                        .tz(
                            `${currentDate.format("YYYY-MM-DD")} ${doc.start}`,
                            "YYYY-MM-DD hh:mm A",
                            doc.timezone,
                        )
                        .utc()
                        .toDate();
                    const endTimestamp = moment
                        .tz(
                            `${currentDate.format("YYYY-MM-DD")} ${doc.end}`,
                            "YYYY-MM-DD hh:mm A",
                            doc.timezone,
                        )
                        .utc()
                        .toDate();

                    timestamps.push({
                        startTimestamp,
                        endTimestamp,
                    });
                    currentDate.add(1, "day");
                }

                for (const { startTimestamp, endTimestamp } of timestamps) {
                    const activityDocuments = await UserActivityModel.find({
                        userId: {
                            $in: filterUserId,
                        },
                        $or: [
                            {
                                joinTimestamp: {
                                    $gte: startTimestamp,
                                    $lte: endTimestamp,
                                },
                            },
                            {
                                leaveTimestamp: {
                                    $gte: startTimestamp,
                                    $lte: endTimestamp,
                                },
                            },
                        ],
                    }).exec();

                    if (activityDocuments.length > 0) {
                        const onlineTime: any = [];
                        const onlineCall: any = [];

                        for (const activityDoc of activityDocuments) {
                            if (
                                activityDoc.type === "session" &&
                                activityDoc.joinTimestamp &&
                                activityDoc.leaveTimestamp
                            ) {
                                const recordExist = onlineTime.find(
                                    (findVal: any) => findVal.userId === activityDoc.userId,
                                );

                                if (recordExist) {
                                    recordExist.event.push({
                                        joinTimestamp: activityDoc.joinTimestamp,
                                        leaveTimestamp: activityDoc.leaveTimestamp,
                                        duration: Math.floor(
                                            (moment.utc(activityDoc.leaveTimestamp).valueOf() -
                                                moment.utc(activityDoc.joinTimestamp).valueOf()) /
                                            1000,
                                        ),
                                    });
                                } else {
                                    onlineTime.push({
                                        userId: activityDoc.userId,
                                        event: [
                                            {
                                                joinTimestamp: activityDoc.joinTimestamp,
                                                leaveTimestamp: activityDoc.leaveTimestamp,
                                                duration: Math.floor(
                                                    (moment.utc(activityDoc.leaveTimestamp).valueOf() -
                                                        moment.utc(activityDoc.joinTimestamp).valueOf()) /
                                                    1000,
                                                ),
                                            },
                                        ],
                                    });
                                }
                            }

                            if (
                                activityDoc.type === "call" &&
                                activityDoc.joinTimestamp &&
                                activityDoc.leaveTimestamp
                            ) {
                                const recordExist = onlineCall.find(
                                    (findVal: any) => findVal.userId === activityDoc.userId,
                                );

                                if (recordExist) {
                                    recordExist.event.push({
                                        joinTimestamp: activityDoc.joinTimestamp,
                                        leaveTimestamp: activityDoc.leaveTimestamp,
                                        duration: Math.floor(
                                            (moment.utc(activityDoc.leaveTimestamp).valueOf() -
                                                moment.utc(activityDoc.joinTimestamp).valueOf()) /
                                            1000,
                                        ),
                                    });
                                } else {
                                    onlineCall.push({
                                        userId: activityDoc.userId,
                                        event: [
                                            {
                                                joinTimestamp: activityDoc.joinTimestamp,
                                                leaveTimestamp: activityDoc.leaveTimestamp,
                                                duration: Math.floor(
                                                    (moment.utc(activityDoc.leaveTimestamp).valueOf() -
                                                        moment.utc(activityDoc.joinTimestamp).valueOf()) /
                                                    1000,
                                                ),
                                            },
                                        ],
                                    });
                                }
                            }
                        }

                        const updatedUser = doc.user.map((user: any) => {
                            const callExist = onlineCall.find(
                                (val: any) => val.userId === user.userId,
                            );
                            const totalCallDuration = callExist
                                ? callExist.event.reduce(
                                    (
                                        acc: any,
                                        curr: {
                                            duration: any;
                                        },
                                    ) => acc + curr.duration,
                                    0,
                                )
                                : 0;
                            const totalCall = callExist ? callExist.event.length : 0;
                            const sessionExist = onlineTime.find(
                                (val: any) => val.userId === user.userId,
                            );
                            const totalOnlineDuration = sessionExist
                                ? sessionExist.event.reduce(
                                    (
                                        acc: any,
                                        curr: {
                                            duration: any;
                                        },
                                    ) => acc + curr.duration,
                                    0,
                                )
                                : 0;

                            return {
                                ...user,
                                totalCall,
                                totalCallDuration,
                                totalOnlineDuration,
                            };
                        });

                        listData.push({
                            startTimestamp,
                            endTimestamp,
                            user: updatedUser,
                        });
                    } else {
                        const updatedUser = doc.user.map((obj: any) => ({
                            ...obj,
                            totalCall: 0,
                            totalCallDuration: 0,
                            totalOnlineDuration: 0,
                        }));

                        listData.push({
                            startTimestamp,
                            endTimestamp,
                            user: updatedUser,
                        });
                    }
                }

                const filterData = {
                    interval: doc.interval,
                    startDate: moment(listData.at(0).localStartDateTime).format(
                        "YYYY-MM-DD",
                    ),
                    startTime: moment(listData.at(0).localStartDateTime).format(
                        "hh:mm A",
                    ),
                    endDate: moment(listData.at(-1).localStartDateTime).format(
                        "YYYY-MM-DD",
                    ),
                    endTime: moment(listData.at(-1).localStartDateTime).format("hh:mm A"),
                };

                resolve({
                    status: 200,
                    filter: filterData,
                    data: listData,
                });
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

    public static callActivityOld(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc?.["Event-Category"] && doc?.Direction) {
                try {
                    if (doc?.State === "confirmed") {
                        const joinTimestamp = moment.utc(doc["Time"]).toDate();

                        const itemDoc = {
                            id: doc["Call-ID"],
                            userId: doc["From-User"],
                            domain: doc["From-Realm"],
                            socketId: [],
                            callId: doc?.["Call-ID"],
                            sipCallId: doc?.["SipCallID"],
                            joinTimestamp: joinTimestamp,
                            leaveTimestamp: null,
                            type: "call",
                            data: [doc],
                        };

                        const activityDocument = new UserActivityModel(itemDoc);
                        await activityDocument.save();

                        /* Set onCall = true (Start) */
                        const sessionDocument = await UserSessionModel.findOne({
                            userId: doc?.["From-User"],
                            domain: doc?.["From-Realm"],
                        });

                        if (sessionDocument) {
                            sessionDocument.onCall = true;
                            sessionDocument.callId = doc?.["Call-ID"];
                            sessionDocument.sipCallId = doc?.["SipCallID"];
                            sessionDocument.lastCall = moment().utc().toDate();
                            await sessionDocument.save();
                        }
                        /* Set onCall = true (End) */
                    } else if (doc?.State === "ended") {
                        const activityDocument = await UserActivityModel.findOne({
                            callId: doc?.["Call-ID"],
                        });

                        if (activityDocument) {
                            const leaveTimestamp = moment.utc(doc?.["Time"]).toDate();
                            activityDocument.leaveTimestamp = leaveTimestamp;
                            activityDocument.data.push(doc);
                            await activityDocument.save();

                            /* Set onCall = false (Start) */
                            const sessionDocument: any = await UserSessionModel.findOne({
                                callId: doc?.["Call-ID"],
                            });

                            if (sessionDocument) {
                                sessionDocument.onCall = false;
                                sessionDocument.callId = null;
                                sessionDocument.sipCallId = null;
                                await sessionDocument.save();
                            }
                            /* Set onCall = false (End) */
                        }
                    }
                } catch (error: any) {
                    console.error("callActivity ~ error:", error.message);
                }

                resolve({
                    status: 200,
                    data: [],
                });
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

    public static callActivityLegacy(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc?.["Event-Category"] && doc?.Direction) {
                try {
                    const sessionDocument: any = await UserSessionModel.findOne({
                        $or: [
                            {
                                userId: doc?.["From-User"],
                                domain: doc?.["From-Realm"],
                            },
                            {
                                callId: doc?.["Call-ID"],
                            },
                        ],
                    });

                    if (sessionDocument) {
                        //   const sessionDocument = await UserActivityModel.findOne({
                        //   $or: [
                        //     { userId: doc?.["From-User"], domain: doc?.["From-Realm"] },
                        //     { callId: doc?.["Call-ID"] },
                        //   ],
                        // });

                        if (doc?.State === "confirmed") {
                            const checkCallIdInDocument =
                                await UserActivityModel.countDocuments({
                                    callId: doc?.["Call-ID"],
                                });

                            if (checkCallIdInDocument === 0) {
                                const joinTimestamp = moment.utc(doc["Time"]).toDate();

                                const itemDoc = {
                                    id: doc["Call-ID"],
                                    userId: doc["From-User"],
                                    domain: doc["From-Realm"],
                                    userUuid: sessionDocument.userUuid,
                                    socketId: [],
                                    callId: doc?.["Call-ID"],
                                    sipCallId: doc?.["SipCallID"],
                                    joinTimestamp: joinTimestamp,
                                    leaveTimestamp: null,
                                    type: "call",
                                    data: [doc],
                                };

                                const activityDocument = new UserActivityModel(itemDoc);
                                await activityDocument.save();

                                /* Set onCall = true (Start) */
                                sessionDocument.onCall = true;
                                sessionDocument.callId = doc?.["Call-ID"];
                                sessionDocument.sipCallId = doc?.["SipCallID"];
                                sessionDocument.lastCall = moment().utc().toDate();
                                await sessionDocument.save();
                                /* Set onCall = true (End) */
                            }
                        } else if (doc?.State === "ended") {
                            const activityDocument = await UserActivityModel.findOne({
                                callId: doc?.["Call-ID"],
                            });

                            if (activityDocument) {
                                const leaveTimestamp = moment.utc(doc?.["Time"]).toDate();
                                activityDocument.leaveTimestamp = leaveTimestamp;
                                activityDocument.data.push(doc);
                                await activityDocument.save();

                                /* Set onCall = false (Start) */
                                sessionDocument.onCall = false;
                                sessionDocument.callId = null;
                                sessionDocument.sipCallId = null;
                                await sessionDocument.save();
                                /* Set onCall = false (End) */
                            }
                        }
                    }
                } catch (error: any) {
                    console.error("callActivity ~ error:", error.message);
                }

                resolve({
                    status: 200,
                    data: [],
                });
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

    public static callActivity(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc?.type && doc?.direction) {
                try {
                    const callUuid = doc?.call_uuid ?? doc?.["Call-ID"];
                    const agentExtension = doc?.agent_extension ?? doc?.["From-User"];
                    const domain = doc?.domain ?? doc?.["From-Realm"];

                    const sessionDocument: any = await UserSessionModel.findOne({
                        $or: [
                            {
                                userId: agentExtension,
                                domain,
                            },
                            {
                                callId: callUuid,
                            },
                        ],
                    });

                    if (sessionDocument) {
                        if (doc?.type === "call-answered") {
                            const checkCallIdInDocument =
                                await UserActivityModel.countDocuments({
                                    callId: callUuid,
                                });

                            if (checkCallIdInDocument === 0) {
                                const joinTimestamp = moment.utc().toDate();

                                const itemDoc = {
                                    id: callUuid,
                                    userId: agentExtension,
                                    domain,
                                    userUuid: sessionDocument.userUuid,
                                    socketId: [],
                                    callId: callUuid,
                                    sipCallId: callUuid,
                                    joinTimestamp: joinTimestamp,
                                    leaveTimestamp: null,
                                    type: "call",
                                    data: [doc],
                                };

                                const activityDocument = new UserActivityModel(itemDoc);
                                await activityDocument.save();

                                /* Set onCall = true (Start) */
                                sessionDocument.onCall = true;
                                sessionDocument.callId = callUuid;
                                sessionDocument.sipCallId = callUuid;
                                sessionDocument.lastCall = moment().utc().toDate();
                                await sessionDocument.save();
                                /* Set onCall = true (End) */
                            }
                        } else if (doc?.type === "call-end") {
                            const activityDocument = await UserActivityModel.findOne({
                                callId: callUuid,
                            });

                            if (activityDocument) {
                                const leaveTimestamp = moment.utc().toDate();
                                activityDocument.leaveTimestamp = leaveTimestamp;
                                activityDocument.data.push(doc);
                                await activityDocument.save();

                                /* Set onCall = false (Start) */
                                sessionDocument.onCall = false;
                                sessionDocument.callId = null;
                                sessionDocument.sipCallId = null;
                                await sessionDocument.save();
                                /* Set onCall = false (End) */
                            }
                        }

                        const emitPayload = {
                            userId: sessionDocument.userId,
                            onCall: sessionDocument.onCall,
                            online: sessionDocument.online,
                            status: sessionDocument.status || "",
                            timeObj: sessionDocument.timeObj || {
                                socket_status: sessionDocument.status,
                                holiday_start_date: null,
                                holiday_end_date: null,
                            },
                        };

                        NatsController.publishEvent("socket.emitRoom", {
                            socketId: doc?.domain,
                            emitter: "user-presence-update",
                            payload: emitPayload,
                        });
                    }
                } catch (error: any) {
                    console.error("callActivity ~ error:", error.message);
                }

                resolve({
                    status: 200,
                    data: [],
                });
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

    public static voicemailActivity(doc: any): Promise<any> {
        return new Promise((resolve) => {
            (async () => {
                if (doc.extension && doc.domain) {
                    try {
                        const sessionDocument = await UserSessionModel.findOne({
                            userId: doc.extension,
                            domain: doc.domain,
                        });

                        if (sessionDocument) {
                            const joinTimestamp = doc.data.time
                                ? moment.utc(doc.data.time).toDate()
                                : moment.utc().toDate();
                            const type = (doc.data.type || "voicemail").toLowerCase();

                            const itemDoc = {
                                userId: doc.extension,
                                domain: doc.domain,
                                socketId: [],
                                userUuid: sessionDocument.userUuid,
                                joinTimestamp: joinTimestamp,
                                leaveTimestamp: joinTimestamp,
                                type: type,
                                data: doc.data || {},
                            };

                            await UserActivityModel.create(itemDoc);
                        }

                        resolve({
                            status: 200,
                            data: [],
                        });
                    } catch (error: any) {
                        console.error(
                            "AuthRepository ~ voicemailActivity ~ error:",
                            error.message,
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
            })();
        });
    }

    public static async getInboundSMSCountNew(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc.uuid) {
                try {
                    const aggregationPipeline = [
                        {
                            $match: {
                                userUuid: doc.uuid,
                                unread: true,
                                type: "sms",
                            },
                        },
                        {
                            $group: {
                                _id: {
                                    didNumber: "$didNumber",
                                    senderNumber: "$from",
                                },
                                count: {
                                    $sum: 1,
                                },
                            },
                        },
                        {
                            $project: {
                                didNumber: "$_id.didNumber",
                                senderNumber: "$_id.senderNumber",
                                count: 1,
                                _id: 0,
                            },
                        },
                    ];

                    const documents =
                        await NotificationModel.aggregate(aggregationPipeline);

                    resolve({
                        status: 200,
                        data: documents,
                    });
                } catch (error: any) {
                    console.error("getInboundSMSCountNew ~ error:", error.message);
                    resolve({
                        status: 422,
                        data: [],
                    });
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

    public static async updateInboundSMSCountNew(
        doc: UpdateInboundSMSCountNew,
    ): Promise<any> {
        return new Promise((resolve) => {
            (async () => {
                if (doc.from && doc.to && doc.domain && doc.extension && doc.uuid) {
                    try {
                        const documents = await NotificationModel.find({
                            uuid: doc.uuid,
                            from: doc.to,
                            didNumber: doc.from,
                            unread: true,
                            type: "sms",
                        });

                        if (documents.length > 0) {
                            await NotificationModel.updateMany(
                                {
                                    uuid: doc.uuid,
                                    from: doc.to,
                                    didNumber: doc.from,
                                    unread: true,
                                    type: "sms",
                                },
                                {
                                    unread: false,
                                },
                            );

                            await sleep(1000);
                            const unreadCount =
                                await NotificationRepository.notificationUnreadCount({
                                    uuid: doc.uuid,
                                });
                            const unreadCountSMS =
                                await NotificationRepository.notificationUnreadCount({
                                    uuid: doc.uuid,
                                    type: "sms",
                                });
                            const omniSummary =
                                await NotificationRepository.omniChannelUnreadSummary({
                                    uuid: doc.uuid,
                                });
                            const unreadTaskCount =
                                await NotificationRepository.notificationUnreadCount({
                                    uuid: doc.uuid,
                                    type: "calendar_task",
                                });

                            const emitDoc = {
                                unread: unreadCount.unread || 0,
                                unreadSMS: unreadCountSMS.unread || 0,
                                unreadOmniCount: omniSummary.unreadOmniCount || 0,
                                omniChannelCounts: omniSummary.omniChannelCounts || [],
                                unreadTaskCount: unreadTaskCount.unread || 0,
                            };

                            //   SocketController.emitRoom(
                            //     `${doc.extension}${doc.domain}`,
                            //     "notification-unread",
                            //     emitDoc
                            //   );
                            NatsController.publishEvent("socket.emitRoom", {
                                socketId: `${doc.extension}${doc.domain}`,
                                emitter: "notification-unread",
                                payload: emitDoc,
                            });

                            //   SocketController.emitRoom(
                            //     `${doc.extension}${doc.domain}`,
                            //     "sms-notification",
                            //     {
                            //       senderNumber: doc.to,
                            //       didNumber: doc.from,
                            //       count: 0,
                            //     }
                            //   );
                            NatsController.publishEvent("socket.emitRoom", {
                                socketId: `${doc.extension}${doc.domain}`,
                                emitter: "sms-notification",
                                payload: {
                                    senderNumber: doc.to,
                                    didNumber: doc.from,
                                    count: 0,
                                },
                            });
                        }

                        resolve({
                            status: 200,
                            data: [],
                        });
                    } catch (error: any) {
                        console.error(
                            "AuthRepository ~ updateInboundSMSCountNew ~ error:",
                            error.message,
                        );
                        resolve({
                            status: 422,
                            data: [
                                {
                                    msg: "Unable to process.",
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
            })();
        });
    }

    // public static async createUser(_request: User): Promise<object> {
    //   return { first_name: "Raman" };
    //   throw new HttpException(401, "Wrong authentication token");
    //   throw Error(`This phone number already exists.`);
    // }

    public static async accountDelete(doc: any): Promise<any> {
        return new Promise((resolve) => {
            (async () => {
                if (doc?.uuid) {
                    try {
                        const userSession = await UserSessionModel.findOne({
                            userUuid: doc?.uuid,
                        }).lean();
                        if (userSession) {
                            const companyUuid = doc?.company_uuid ?? userSession?.companyUuid;
                            await UserSessionModel.deleteMany({
                                userUuid: doc?.uuid,
                            });
                            await UserActivityModel.deleteMany({
                                socketId: {
                                    $in: userSession?.socketId,
                                },
                            });
                            if (String(doc?.role ?? "").trim().toUpperCase() === "ADMIN") {
                                await NotificationModel.deleteMany({
                                    companyUuid: companyUuid,
                                });
                            }

                            resolve({
                                status: 200,
                                data: [],
                            });
                        }

                        resolve({
                            status: 422,
                            data: [
                                {
                                    msg: "Session not found.",
                                },
                            ],
                        });
                    } catch (error: any) {
                        resolve({
                            status: 422,
                            data: [
                                {
                                    msg: "Unable to process.",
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
            })();
        });
    }
    public static async campaignEventLogs(
        req: any,
        res: Response,
    ): Promise<object | Array<Object>> {
        try {
            let { campaignDetail, userDetail, eventType } = req;

            if (eventType === "INSERT") {
                const exitData = await CampaignEventLogs.countDocuments({
                    "campaignDetail.campaignId": campaignDetail?.campaignId,
                });

                if (exitData > 0) {
                    await CampaignEventLogs.updateOne(
                        {
                            "campaignDetail.campaignId": campaignDetail?.campaignId,
                        },
                        {
                            $push: {
                                userDetail: {
                                    $each: [userDetail],
                                },
                            },
                        },
                    );
                } else {
                    await CampaignEventLogs.create({
                        campaignDetail: campaignDetail,
                        userDetail: [userDetail],
                    });
                }
            }

            if (eventType === "DELETE") {
                await CampaignEventLogs.updateOne(
                    {
                        "campaignDetail.campaignId": campaignDetail?.campaignId,
                    },
                    {
                        $pull: {
                            userDetail,
                        },
                    },
                );
            }

            const getfetchDetail = await CampaignEventLogs.find({
                "campaignDetail.companyId": campaignDetail?.companyId,
            }).lean();

            // If no campaign found, return early
            if (!getfetchDetail?.length) {
                return [];
            }

            // Fetch all user sessions for this company
            const userSessions = await UserSessionModel.find({
                companyUuid: campaignDetail?.companyId,
                online: true,
            })
                .select("socketId -_id")
                .lean();

            const allSocketIds = userSessions.flatMap((s) =>
                Array.isArray(s.socketId) ? s.socketId : s.socketId ? [s.socketId] : [],
            );

            //  Remove duplicates
            const uniqueSocketIds = [...new Set(allSocketIds)];

            // console.error("Unique Socket IDs:", uniqueSocketIds);

            // Emit to all socket IDs
            if (uniqueSocketIds.length > 0) {
                await NatsController.publishEvent("socket.emitSocketId", {
                    socketId: uniqueSocketIds,
                    emitter: "campaign-global-event-logs",
                    payload: getfetchDetail,
                });
            } else {
            }

            // Return the fetched campaign details
            return getfetchDetail;
        } catch (error: any) {
            return {
                message: error.message,
            };
        }
    }

    public static async getRunningCampaignLogs(
        req: any,
        res: Response,
    ): Promise<object | Array<Object>> {
        try {
            let { companyId } = req;

            const getfetchDetail = await CampaignEventLogs.find({
                "campaignDetail.companyId": companyId,
            }).lean();

            return getfetchDetail;
        } catch (error: any) {
            return {
                message: error.message,
            };
        }
    }

    public static async userMeetingParticipantUpdate(
        req: any,
        res: Response,
    ): Promise<object | Array<Object>> {
        try {
            let { jid, meetingId, userUuid } = req;
            const addMeetingParticipant: any = await MeetParticipantLogModel.create({
                jid: jid,
                chatId: meetingId,
                userUuid: userUuid,
            });
            return addMeetingParticipant;
        } catch (error: any) {
            return {
                message: error.message,
            };
        }
    }

    public static async userLiveCall(
        req: any,
        res: Response,
    ): Promise<object | Array<Object>> {
        try {
            const agentCollection = QueueAgentModel.collection.name;
            const liveCallCollection = LiveCallModel.collection.name;
            const queues = (
                await QueueModel.aggregate([
                    {
                        $match: {
                            domain: req?.domain,
                            type: "QUEUE",
                        },
                    },
                    {
                        $project: {
                            uuid: 1,
                            name: 1,
                            extension: 1,
                        },
                    },
                    {
                        $addFields: {
                            queueUuid: { $ifNull: ["$uuid", { $toString: "$_id" }] },
                        },
                    },
                    {
                        $lookup: {
                            from: agentCollection,
                            let: { queueId: "$_id" },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: { $eq: ["$queue_uuid", "$$queueId"] },
                                    },
                                },
                                {
                                    $match: { status: "Available" },
                                },
                                {
                                    $count: "available_count",
                                },
                            ],
                            as: "available_agent",
                        },
                    },
                    {
                        $addFields: {
                            available_count: {
                                $ifNull: [
                                    { $arrayElemAt: ["$available_agent.available_count", 0] },
                                    0,
                                ],
                            },
                        },
                    },
                    {
                        $lookup: {
                            from: liveCallCollection,
                            let: { queueUuid: "$queueUuid" },
                            pipeline: [
                                {
                                    $match: {
                                        call_type: "queue",
                                        domain: req?.domain,
                                        $expr: { $eq: ["$forward_value", "$$queueUuid"] },
                                    },
                                },
                                {
                                    $group: {
                                        _id: null,
                                        total_calls: { $sum: 1 },
                                        avg_talk_time_sec: { $avg: "$talk_time_sec" },
                                        avg_wait_time_sec: { $avg: "$wait_time_sec" },
                                        sla_within_20_count: {
                                            $sum: {
                                                $cond: [{ $lte: ["$wait_time_sec", 20] }, 1, 0],
                                            },
                                        },
                                    },
                                },
                                {
                                    $project: {
                                        _id: 0,
                                        total_calls: 1,
                                        avg_talk_time_sec: 1,
                                        avg_wait_time_sec: 1,
                                        sla_within_20_count: 1,
                                    },
                                },
                            ],
                            as: "stats",
                        },
                    },
                    {
                        $addFields: {
                            stats: {
                                $ifNull: [
                                    { $arrayElemAt: ["$stats", 0] },
                                    {
                                        total_calls: 0,
                                        avg_talk_time_sec: 0,
                                        avg_wait_time_sec: 0,
                                        sla_within_20_count: 0,
                                    },
                                ],
                            },
                        },
                    },
                    {
                        $addFields: {
                            sla_within_20_sec_percent: {
                                $cond: [
                                    { $gt: ["$stats.total_calls", 0] },
                                    {
                                        $multiply: [
                                            {
                                                $divide: [
                                                    "$stats.sla_within_20_count",
                                                    "$stats.total_calls",
                                                ],
                                            },
                                            100,
                                        ],
                                    },
                                    0,
                                ],
                            },
                            total_calls: "$stats.total_calls",
                            avg_talk_time_sec: "$stats.avg_talk_time_sec",
                            avg_wait_time_sec: "$stats.avg_wait_time_sec",
                        },
                    },
                    {
                        $project: {
                            _id: 0,
                            name: 1,
                            uuid: "$queueUuid",
                            extension: 1,
                            available_count: 1,
                            avg_talk_time_sec: 1,
                            avg_wait_time_sec: 1,
                            sla_within_20_sec_percent: 1,
                            total_calls: 1,
                        },
                    },
                ])
            ).map((queue: any) => ({
                ...queue,
                avg_talk_time_sec: Number((queue?.avg_talk_time_sec ?? 0).toFixed(2)),
                avg_wait_time_sec: Number((queue?.avg_wait_time_sec ?? 0).toFixed(2)),
                sla_within_20_sec_percent: Number(
                    (queue?.sla_within_20_sec_percent ?? 0).toFixed(2),
                ),
            }));

            NatsController.publishEvent("socket.emitSocketId", {
                socketId: [req?.socketId],
                emitter: "dash-live-queue-calls-response",
                payload: {
                    success: true,
                    data: {
                        message: "Success",
                        result: queues ?? [],
                    },
                },
            });

            return queues;
        } catch (error: any) {
            return {
                message: error.message,
            };
        }
    }

    public static async userSessionInfo(req: any): Promise<any> {
        try {
            const userUuid = req?.userUuid;

            if (!userUuid) {
                return {
                    status: 422,
                    success: false,
                    data: [{ msg: "Missing required fields." }],
                };
            }

            const userSession = await UserSessionModel.findOne({
                userUuid,
            }).lean();

            if (!userSession) {
                return {
                    status: 422,
                    success: false,
                    data: [{ msg: "User session not found." }],
                };
            }

            return {
                status: 200,
                success: true,
                data: {
                    message: "Success",
                    result: userSession,
                },
            };
        } catch (error: any) {
            return {
                status: 422,
                success: false,
                data: [{ msg: error.message }],
            };
        }
    }
}
