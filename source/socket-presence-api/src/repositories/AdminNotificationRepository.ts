import { AdminNotificationModel } from "@/models/AdminNotificationModel";
import { AdminNotificationDeliveryModel } from "@/models/AdminNotificationDeliveryModel";
import { NatsController } from "@/controllers/NatsController";
import { UserSessionModel } from "@/models/UserSessionModel";

const BULK_WRITE_SIZE = 1000;

type NotificationTarget = {
    companyUuid: string;
    companyDomain: string;
    userUuid: string;
};

type NotificationDelivery = {
    companyUuid: string;
    companyDomain: string;
    userUuids: string[];
};

const addDelivery = (deliveries: Map<string, NotificationDelivery>, target: NotificationTarget) => {
    const delivery = deliveries.get(target.companyUuid) ?? {
        companyUuid: target.companyUuid,
        companyDomain: target.companyDomain,
        userUuids: [],
    };
    delivery.userUuids.push(target.userUuid);
    deliveries.set(target.companyUuid, delivery);
};

const getNotificationTargets = (users: any[]): NotificationTarget[] => {
    return users
        .map((user) => {
            const companyUuid = String(user?.companyUuid ?? "").trim();
            const companyDomain = String(user?.companyDomain ?? "").trim();
            const userUuid = String(user?.userUuid ?? "").trim();

            return companyUuid && companyDomain && userUuid
                ? { companyUuid, companyDomain, userUuid }
                : null;
        })
        .filter(Boolean) as NotificationTarget[];
};

const getUniqueCompanyTargets = (targets: NotificationTarget[]): NotificationTarget[] => {
    return Array.from(
        new Map(targets.map((target) => [target.companyUuid, target])).values(),
    );
};

export class AdminNotificationRepository {
    public static async status(doc: any): Promise<any> {
        const userUuid = String(doc?.uuid ?? "").trim();
        const notificationUuid = String(doc?.adminNotificationUuid ?? "").trim();

        if (!userUuid || !notificationUuid) {
            return {
                status: 422,
                data: [{ msg: "User UUID and admin notification UUID are required." }],
            };
        }

        try {
            await AdminNotificationModel.updateMany(
                {
                    userUuid,
                    adminNotificationUuid: notificationUuid,
                    unread: true,
                },
                { unread: false },
            );

            const unread = await AdminNotificationModel.countDocuments({
                userUuid,
                unread: true,
            });
            const session = await UserSessionModel.findOne({ userUuid }).lean();

            for (const socketId of session?.socketId ?? []) {
                NatsController.publishEvent("socket.emitSocketId", {
                    socketId,
                    emitter: "admin-notification-unread",
                    payload: { unread },
                });
            }

            return { status: 200, unread, data: [] };
        } catch (error: any) {
            console.error("AdminNotificationRepository ~ status ~ error:", error);
            return {
                status: 422,
                data: [{ msg: error?.message ?? "Unable to update notification." }],
            };
        }
    }

    public static async create(doc: any): Promise<any> {
        const adminNotificationUuid = String(doc?.adminNotificationUuid ?? "").trim();
        const users = Array.isArray(doc?.users) ? doc.users : [];

        if (!adminNotificationUuid || !users.length) {
            return {
                status: 422,
                data: [{ msg: "Notification key and recipients are required." }],
            };
        }

        try {
            const notification = doc?.notification ?? {};
            const targets = getNotificationTargets(users);
            const role = doc?.role ?? "GLOBAL";
            const isGlobalNotification = role === "GLOBAL";
            const shouldEmit = doc?.emitAfterPersist !== false;

            if (!targets.length) {
                return { status: 200, data: [] };
            }

            const time = notification?.publishAt ? new Date(notification.publishAt) : new Date();
            const details = {
                ...(notification?.details ?? {}),
                version: notification?.version ?? null,
                role,
                publishAt: notification?.publishAt ?? null,
            };
            const operations = targets.map((target) => ({
                updateOne: {
                    filter: {
                        adminNotificationUuid,
                        userUuid: target.userUuid,
                    },
                    update: {
                        $setOnInsert: {
                            uuid: target.userUuid,
                            adminNotificationUuid,
                            domain: target.companyDomain,
                            companyUuid: target.companyUuid,
                            userUuid: target.userUuid,
                            type: notification?.type ?? "system_update",
                            time,
                            unread: true,
                            title: notification?.title ?? null,
                            description: notification?.description ?? null,
                            details,
                        },
                    },
                    upsert: true,
                },
            }));

            const deliveries = new Map<string, NotificationDelivery>();

            for (let start = 0; start < operations.length; start += BULK_WRITE_SIZE) {
                const result: any = await AdminNotificationModel.bulkWrite(
                    operations.slice(start, start + BULK_WRITE_SIZE),
                    { ordered: false },
                );

                for (const index of Object.keys(result?.upsertedIds ?? {})) {
                    const target = targets[start + Number(index)];
                    if (target && !isGlobalNotification) {
                        addDelivery(deliveries, target);
                    }
                }
            }

            if (isGlobalNotification && shouldEmit) {
                for (const target of getUniqueCompanyTargets(targets)) {
                    const result: any = await AdminNotificationDeliveryModel.updateOne(
                        {
                            adminNotificationUuid,
                            companyUuid: target.companyUuid,
                        },
                        {
                            $setOnInsert: {
                                adminNotificationUuid,
                                companyUuid: target.companyUuid,
                                companyDomain: target.companyDomain,
                                role,
                            },
                        },
                        { upsert: true },
                    );

                    if (result?.upsertedCount) {
                        addDelivery(deliveries, target);
                    }
                }
            }

            return {
                status: 200,
                data: Array.from(deliveries.values()),
            };
        } catch (error: any) {
            console.error("AdminNotificationRepository ~ create ~ error:", error);
            return {
                status: 422,
                data: [{ msg: error?.message ?? "Unable to create notifications." }],
            };
        }
    }
}
