import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { SmsApiService } from "@/services/SmsApiService";
import { ResponseModel } from "@/base/ResponseModel";
import { NotificationRepository } from "@/repositories/NotificationRepository";
import {
    IEmailSend,
    INormalNotificationRequest,
    INotificationRequest,
} from "@/interfaces/INotificationRequest";
import { SocketApiService } from "@/services/SocketApiService";
import { NotificationHelper } from "@/helpers/NotificationHelper";
import { NotificationService } from "@/services/NotificationService";

export class NotificationController extends BaseController {
    public serverVersion = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            return response.status(200).send(`App version: ${process.version}`);
        } catch (error: any) {
            if (!super.isNull(error.HttpStatusCode)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.Unexpected, error, response);
            }
        }
    };

    public sendEmail = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            const requestData: IEmailSend = request.body;
            const result = await NotificationRepository.sendEmail(requestData);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success", result },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public pushNotification = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            const requestData: INotificationRequest = request.body;
            const result = await NotificationRepository.pushNotification(requestData);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success", result },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public normalPushNotification = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            console.log("Reached Step 1");
            const requestData: INormalNotificationRequest = request.body;
            const result = await NotificationRepository.normalPushNotification(
                requestData,
            );

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success", result },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public notificationSend = async (
        request: Request,
        response: Response,
    ): Promise<any> => {
        try {
            const requestData: any = request.body;
            const finalResponseAr: Array<any> = [];

            const notificationPayload = requestData?.notification_payload;
            const notificationSettings = requestData?.notification_settings;

            if (!notificationPayload || !notificationSettings) {
                return response.status(400).send(
                    new ResponseModel({
                        success: false,
                        data: {
                            message: "notification_payload and notification_settings are required",
                        },
                    }),
                );
            }

            const notificationType = notificationPayload?.type;

            if (!notificationType) {
                return response.status(400).send(
                    new ResponseModel({
                        success: false,
                        data: {
                            message: "Notification type is required",
                        },
                    }),
                );
            }

            const settingsByType =
                notificationSettings?.[notificationType] ||
                (notificationType === "security_alert"
                    ? notificationSettings?.security_alert ||
                    notificationSettings?.settings_update || {
                        email: true,
                        socket: true,
                        sms: false,
                        push: true,
                    }
                    : null);

            if (!settingsByType) {
                return response.status(400).send(
                    new ResponseModel({
                        success: false,
                        data: {
                            message: `Notification settings not found for type: ${notificationType}`,
                        },
                    }),
                );
            }

            const email = Boolean(settingsByType?.email);
            const socket = Boolean(settingsByType?.socket);
            const sms = Boolean(settingsByType?.sms);
            const push = Boolean(settingsByType?.push);

            if (socket) {
                const socketPayload = notificationPayload?.socket_notification?.data;

                if (!socketPayload) {
                    console.warn("Socket enabled but socket payload missing");
                } else {
                    const socketApiResponse = await SocketApiService.callSocketApi(
                        "notification-send",
                        "POST",
                        socketPayload,
                    );

                    finalResponseAr.push({
                        channel: "socket",
                        result: socketApiResponse?.data?.data,
                    });
                }
            }

            if (email) {
                const emailPayload = notificationPayload?.email_notification;

                if (!emailPayload?.data) {
                    console.warn("Email enabled but email payload missing");
                } else {
                    const result = await NotificationRepository.sendEmailNotification(
                        emailPayload,
                    );

                    finalResponseAr.push({
                        channel: "email",
                        result,
                    });
                }
            }

            const smsPayload = notificationPayload?.sms_notification?.data;

            if (sms) {
                const serviceType = notificationPayload?.sms_notification?.service_type;
                const socketType = notificationPayload?.socket_notification?.data?.type;

                if (!smsPayload) {
                    console.warn("SMS enabled but SMS payload missing");
                } else if (serviceType === "DIDWW" && socketType !== "omni_channel") {
                    const smsApiResponse = await SmsApiService.callSmsApi(
                        "sms/send-notification-didww",
                        "POST",
                        smsPayload,
                    );

                    finalResponseAr.push({
                        channel: "sms",
                        provider: "DIDWW",
                        result: smsApiResponse?.data?.data,
                    });

                } else if (serviceType === "TELNYX") {
                    const smsApiResponse = await SmsApiService.callSmsApi(
                        "sms/send-notification-telnyx",
                        "POST",
                        smsPayload,
                    );

                    finalResponseAr.push({
                        channel: "sms",
                        provider: "TELNYX",
                        result: smsApiResponse?.data?.data,
                    });

                } else {
                    console.warn("SMS skipped due to unsupported service type or omni_channel", {
                        serviceType,
                        socketType,
                        to: smsPayload?.to || null,
                    });
                }
            }

            if (push) {
                const deviceNotificationData = notificationPayload?.device_notification?.data;
                let { title, body, type } = deviceNotificationData || {};
                const { user: userData } = deviceNotificationData || {};

                const deviceToken = userData?.devices?.[0]?.device_token;
                const deviceType = userData?.devices?.[0]?.device_type;

                if (!deviceToken) {
                    console.warn("Push enabled but device token missing", {
                        userUuid: userData?.uuid,
                        deviceCount: userData?.devices?.length || 0,
                    });
                } else {
                    if ((!title || !body) && type === "missed") {
                        title = title ? title : "New Notification";
                        body = body ? body : smsPayload?.body || "You have a new notification";
                    }

                    const pushData = await NotificationService.sendFcmNotification(
                        deviceToken,
                        {
                            title,
                            body,
                            type,
                            deviceType,
                        },
                        "",
                        type,
                    );

                    finalResponseAr.push({
                        channel: "push",
                        result: pushData,
                    });
                }
            }

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result: finalResponseAr,
                    },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };
}
