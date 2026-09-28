import { NatsController } from "@/controllers/NatsController";
import { IDeleteNotification } from "@/interfaces/SmsInterface";
import { NotificationModel } from "@/models/NotificationModel";
import { UserSessionModel } from "@/models/UserSessionModel";

export class NotificationRepository {
    public static async notificationUnreadCount(doc: any): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc?.uuid) {
                try {
                    let unreadCount = 0;
                    const query: any = {
                        uuid: doc.uuid,
                        unread: true,
                    };
                    if (doc?.type) {
                        query.type = doc?.type;
                    }
                    if (doc?.didNumber) {
                        query.didNumber = doc?.didNumber;
                    }
                    unreadCount = await NotificationModel.countDocuments(query).exec();

                    resolve({
                        status: 200,
                        unread: unreadCount,
                    });
                } catch (error) {
                    console.error(
                        "NotificationRepository ~ notificationUnreadCount ~ error:",
                        error
                    );
                    resolve({
                        status: 422,
                        data: [
                            {
                                msg: error?.message,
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

    public static async omniChannelUnreadSummary(doc: { uuid: string }): Promise<any> {
        if (!doc?.uuid) {
            return {
                status: 422,
                unreadOmniCount: 0,
                omniChannelCounts: [],
                data: [{ msg: "Missing required fields." }],
            };
        }

        try {
            const [summary] = await NotificationModel.aggregate([
                {
                    $match: {
                        uuid: doc.uuid,
                        type: "omni_channel",
                        unread: true,
                    },
                },
                {
                    $facet: {
                        total: [{ $count: "count" }],
                        byChannelCategory: [
                            {
                                $group: {
                                    _id: {
                                        channel_category: "$channel_category",
                                        from: "$from",
                                        didNumber: "$didNumber",
                                    },
                                    count: { $sum: 1 },
                                },
                            },
                            {
                                $sort: {
                                    "_id.channel_category": 1,
                                    count: -1,
                                    "_id.from": 1,
                                },
                            },
                            {
                                $group: {
                                    _id: "$_id.channel_category",
                                    total: { $sum: "$count" },
                                    senders: {
                                        $push: {
                                            from: "$_id.from",
                                            didNumber: "$_id.didNumber",
                                            count: "$count",
                                        },
                                    },
                                },
                            },
                            {
                                $project: {
                                    _id: 0,
                                    channel_category: "$_id",
                                    total: 1,
                                    senders: 1,
                                },
                            },
                            { $sort: { channel_category: 1 } },
                        ],
                    },
                },
            ]).exec();

            return {
                status: 200,
                unreadOmniCount: summary?.total?.[0]?.count || 0,
                omniChannelCounts: summary?.byChannelCategory || [],
            };
        } catch (error) {
            console.error("NotificationRepository ~ omniChannelUnreadSummary ~ error:", error);
            return {
                status: 422,
                unreadOmniCount: 0,
                omniChannelCounts: [],
                data: [{ msg: error?.message }],
            };
        }
    }

    public static async notificationList(doc: { uuid: string }): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc?.uuid) {
                try {
                    const list = [];

                    const unreadResult = await NotificationRepository.notificationUnreadCount({ uuid: doc?.uuid });
                    const unreadCount = unreadResult.unread || 0;

                    const unreadResultSMS = await NotificationRepository.notificationUnreadCount({
                        uuid: doc?.uuid,
                        type: "sms",
                    });
                    const unreadCountSMS = unreadResultSMS.unread || 0;

                    const omniSummary = await NotificationRepository.omniChannelUnreadSummary({
                        uuid: doc?.uuid,
                    });
                    const unreadOmniCount = omniSummary.unreadOmniCount || 0;
                    const omniChannelCounts = omniSummary.omniChannelCounts || [];

                    const documents = await NotificationModel.find({ userUuid: doc?.uuid }).sort({ createdAt: -1 }).lean();

                    if (documents?.length > 0) {
                        list.push(...documents);
                    }

                    resolve({
                        status: 200,
                        unread: unreadCount,
                        unreadSMS: unreadCountSMS,
                        unreadOmniCount,
                        omniChannelCounts,
                        data: list,
                    });
                } catch (error) {
                    console.error("NotificationRepository ~ notificationList ~ error:", error);
                    resolve({
                        status: 422,
                        data: [
                            {
                                msg: error?.message,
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

    public static async notificationStatus(doc: {
        uuid: string;
        id: any;
        type: string | null;
        didNumber: Array<any>;
    }): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc?.uuid && doc?.id) {
                try {
                    let filter: any = {};
                    if (doc?.id === "all") {
                        if (doc?.type) {
                            const didNumbers = Array.isArray(doc?.didNumber)
                                ? doc?.didNumber
                                : [doc?.didNumber];
                            filter = {
                                userUuid: doc?.uuid,
                                type: doc?.type,
                                didNumber: { $in: didNumbers },
                                unread: true,
                            };
                        } else {
                            filter = { userUuid: doc?.uuid, unread: true };
                        }
                    } else {
                        filter = { _id: doc?.id, unread: true };
                    }

                    /* Update documents: unread = false */
                    const documents = await NotificationModel.find(filter).lean();
                    if (documents?.length > 0) {
                        for (const val of documents) {
                            await NotificationModel.findByIdAndUpdate(val._id, {
                                unread: false,
                            });
                        }
                    }

                    let unreadCount = 0;
                    let unreadCountSMS = 0;
                    let unreadOmniCount = 0;
                    let omniChannelCounts: any[] = [];
                    let unreadTaskCount = 0;

                    if (
                        doc?.id !== "all" ||
                        (doc?.id === "all" &&
                            (doc?.type == "sms" || doc?.type == "omni_channel") &&
                            doc?.didNumber)
                    ) {
                        const unreadResult =
                            await NotificationRepository.notificationUnreadCount({
                                uuid: doc?.uuid,
                            });

                        unreadCount = unreadResult.unread || 0;

                        const unreadResultSMS =
                            await NotificationRepository.notificationUnreadCount({
                                uuid: doc?.uuid,
                                type: "sms",
                            });

                        unreadCountSMS = unreadResultSMS.unread || 0;

                        const omniSummary = await NotificationRepository.omniChannelUnreadSummary({
                            uuid: doc?.uuid,
                        });

                        unreadOmniCount = omniSummary.unreadOmniCount || 0;
                        omniChannelCounts = omniSummary.omniChannelCounts || [];

                        const unreadResultTask =
                            await NotificationRepository.notificationUnreadCount({
                                uuid: doc?.uuid,
                                type: "calendar_task",
                            });

                        unreadTaskCount = unreadResultTask.unread || 0;
                    }

                    /* Get User socketId & emit unreadCount */
                    const userSession = await UserSessionModel.findOne({
                        userUuid: doc?.uuid,
                    }).lean();
                    if (userSession && userSession.socketId) {
                        userSession.socketId.forEach((socketId) => {
                            //   SocketController.emitSocketId(socketId, "notification-unread", {
                            //     unread: unreadCount,
                            //     unreadSMS: unreadCountSMS,
                            //   });
                            NatsController.publishEvent("socket.emitSocketId", {
                                socketId: socketId,
                                emitter: "notification-unread",
                                payload: {
                                    unread: unreadCount,
                                    unreadSMS: unreadCountSMS,
                                    unreadOmniCount: unreadOmniCount,
                                    omniChannelCounts,
                                    unreadTaskCount: unreadTaskCount,
                                },
                            });
                        });
                    }

                    resolve({
                        status: 200,
                        unread: unreadCount,
                        unreadOmniCount,
                        omniChannelCounts,
                        data: [],
                    });
                } catch (error) {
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

    public static async deleteNotification(
        doc: IDeleteNotification
    ): Promise<any> {
        return new Promise(async (resolve) => {
            if (doc?.uuid && doc?.id) {
                try {
                    const deleteNotification = await NotificationModel.deleteMany({
                        _id: { $in: doc?.id },
                    });
                    if (deleteNotification.deletedCount > 0) {
                        let unreadCount = 0;
                        let unreadCountSMS = 0;
                        let unreadOmniCount = 0;
                        let omniChannelCounts: any[] = [];
                        let unreadTaskCount = 0;

                        const unreadResult =
                            await NotificationRepository.notificationUnreadCount({
                                uuid: doc?.uuid,
                            });

                        unreadCount = unreadResult.unread || 0;

                        const unreadResultSMS =
                            await NotificationRepository.notificationUnreadCount({
                                uuid: doc?.uuid,
                                type: "sms",
                            });

                        unreadCountSMS = unreadResultSMS.unread || 0;

                        const omniSummary =
                            await NotificationRepository.omniChannelUnreadSummary({
                                uuid: doc?.uuid,
                            });

                        unreadOmniCount = omniSummary.unreadOmniCount || 0;
                        omniChannelCounts = omniSummary.omniChannelCounts || [];

                        const unreadResultTask =
                            await NotificationRepository.notificationUnreadCount({
                                uuid: doc?.uuid,
                                type: "calendar_task",
                            });

                        unreadTaskCount = unreadResultTask.unread || 0;

                        /* Get User socketId & emit unreadCount */
                        const userSession = await UserSessionModel.findOne({
                            userUuid: doc?.uuid,
                        }).lean();
                        if (userSession && userSession.socketId) {
                            userSession.socketId.forEach((socketId) => {
                                // SocketController.emitSocketId(socketId, "notification-unread", {
                                //   unread: unreadCount,
                                //   unreadSMS: unreadCountSMS,
                                // });
                                NatsController.publishEvent("socket.emitSocketId", {
                                    socketId: socketId,
                                    emitter: "notification-unread",
                                    payload: {
                                        unread: unreadCount,
                                        unreadSMS: unreadCountSMS,
                                        unreadOmniCount: unreadOmniCount,
                                        omniChannelCounts,
                                        unreadTaskCount: unreadTaskCount,
                                    },
                                });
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
                                msg: "Something went wrong",
                            },
                        ],
                    });
                } catch (error) {
                    resolve({
                        status: 422,
                        data: [
                            {
                                msg: error?.message,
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

    // public static async notificationSettingUpdate(doc: { uuid: string; extension: any; domain: string; settings: string; }): Promise<any> {
    //     return new Promise(async (resolve) => {
    //         if (doc && doc.uuid && doc.extension && doc.domain && doc.settings) {
    //             try {
    //                 const queryFilter = {
    //                     userId: doc.extension,
    //                     domain: doc.domain,
    //                 };
    //                 const sessionDocument = await UserSessionModel.findOne(queryFilter);

    //                 if (sessionDocument) {
    //                     sessionDocument.settings = typeof doc.settings === "string" ? JSON.parse(doc.settings) : doc.settings;
    //                     await sessionDocument.save();

    //                     /* Emit socket events for each socket ID */
    //                     sessionDocument.socketId.forEach((val) => {
    //                         SocketController.emitSocketId(
    //                             val,
    //                             "notification-settings",
    //                             doc.settings,
    //                         );
    //                         NatsController.publishEvent("socket.emitSocketId", {
    //                           socketId: val,
    //                           emitter: "notification-settings",
    //                           payload: doc.settings,
    //                         });
    //                     });
    //                 }

    //                 resolve({
    //                     status: 200,
    //                     data: [],
    //                 });
    //             } catch (error) {
    //                 console.error(
    //                     "NotificationController ~ notificationSettingUpdate ~ error:",
    //                     error,
    //                 );
    //                 resolve({
    //                     status: 422,
    //                     data: [{
    //                         msg: error.message
    //                     }],
    //                 });
    //             }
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
}
