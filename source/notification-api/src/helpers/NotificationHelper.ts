// src/helpers/NotificationHelper.ts
import admin from "../config/firebase";
interface FCMMessagePayload {
    topic: string; // topic name to send the notification
    notification: {
        title: string;
        body: string;
    };
    data?: {
        [key: string]: string; // key-value string pairs (custom data)
    };
    android?: {
        priority?: "normal" | "high";
        notification?: {
            sound?: string;
            clickAction?: string;
        };
    };
    apns: {
        payload: {
            aps: {
                sound: string,
                badge: number,
                alert: string,
            },
        },
    };
}

export class NotificationHelper {
    static async sendPushNotification(
        fcmToken: string,
        payload: { title: string; body: string },
        data: any = {}
    ) {
        try {
            const message = {
                token: fcmToken,
                notification: {
                    title: payload.title,
                    body: payload.body,
                },
                data, // Optional custom payload
                apns: {
                    payload: {
                        aps: {
                            alert: {
                                title: payload.title,
                                body: payload.body,
                            },
                            sound: "default",
                            badge: 1,
                            contentAvailable: true,
                        },
                    },
                },
            };

            console.log("FCM token:", fcmToken);

            if (fcmToken !== undefined && fcmToken !== null && fcmToken !== "") {
                const response = await admin.messaging().send(message);
                console.log("✅ Push notification sent:", response);
                return response;
            } else {
                console.log("⚠️ No FCM token provided, skipping push notification.");
                return null;
            }

        } catch (error) {
            console.error("❌ Error sending push notification:", error);
            throw error;
        }
    }



    async sendTopicNotification(
        topic: string,
        title: string,
        body: string
    ) {
        try {
            const message: FCMMessagePayload = {
                topic,
                notification: {
                    title,
                    body,
                },
                data: {
                    type: "system",
                    click_action: "FLUTTER_NOTIFICATION_CLICK", // for Flutter support
                },
                android: {
                    priority: "high",
                },
                apns: {
                    payload: {
                        aps: {
                            sound: "default",
                            badge: 1,
                            alert: title,
                        },
                    },
                },
            };

            const response = await admin.messaging().send(message);
            console.log("✅ Topic message sent successfully:", response);
            return response;
        } catch (error) {
            console.error("❌ Error sending topic notification:", error);
            throw error;
        }
    };
}
