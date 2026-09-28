import { Request, Response } from "express";
import BaseController from "@/controllers/BaseController";
import { SmsController } from "@/controllers/SmsController";
import { AlertService } from "@/services/alerts/AlertService";
import CommonHelper from "@/helpers/CommonHelper";
import User from "@/models/User";

const normalizeOptionalString = (value: any): string | undefined => {
    if (typeof value !== "string") {
        return undefined;
    }

    const normalized = value.trim();
    return normalized ? normalized : undefined;
};

export default class AlertController extends BaseController {
    public sendOperatorSecurityAlertNotification = async (request: Request, response: Response): Promise<any> => {
        const requestData = request.body || {};
        const recipient = requestData.recipient || {};
        const alert = requestData.alert || {};
        const securityAlertSettings = requestData?.notification_settings?.security_alert || {};
        const sendEmail = Boolean(securityAlertSettings.email);
        const sendSms = Boolean(securityAlertSettings.sms);
        let companyUuid = normalizeOptionalString(requestData.company_uuid);
        const userUuid = normalizeOptionalString(requestData.user_uuid);

        if (!companyUuid && userUuid) {
            const user: any = await User.findOne({
                attributes: ["company_uuid"],
                where: {
                    uuid: userUuid,
                },
            });
            companyUuid = normalizeOptionalString(user?.company_uuid);
        }

        // Platform alerts have no company; notification-api then uses the MCM SendGrid sender.

        if (!sendEmail && !sendSms) {
            const channelError: any = new Error("At least one security-alert notification channel is required.");
            channelError.statusCode = 422;
            throw channelError;
        }

        if (sendEmail && !recipient.email) {
            const emailError: any = new Error("Recipient email is required when the email channel is enabled.");
            emailError.statusCode = 422;
            throw emailError;
        }

        if (sendSms && (!recipient.phone || !requestData.sms_body)) {
            const smsError: any = new Error("Recipient phone and sms_body are required when the SMS channel is enabled.");
            smsError.statusCode = 422;
            throw smsError;
        }

        const notificationData: any = {
            type: "security_alert",
            notification_settings: requestData.notification_settings,
            email_notification: sendEmail ? {
                subject: alert.title,
                body: "SECURITY_ALERT_NOTIFICATION",
                template: true,
                data: {
                    subject: alert.title,
                    body: alert.summary,
                    title: alert.title,
                    description: alert.summary,
                    name: recipient.name || "Security Team",
                    severity: alert.severity || "SEV-3",
                    action_url: requestData.action_url,
                },
            } : null,
            sms_notification: sendSms ? {
                service_type: requestData.sms_provider || "DIDWW",
                data: {
                    to: recipient.phone,
                    body: requestData.sms_body,
                },
            } : null,
        };

        const deliveryResult = await SmsController.sendNotification(
            notificationData,
            recipient.email || "",
            null,
            null,
            companyUuid,
        );
        const expectedChannels = [
            ...(sendEmail ? ["email"] : []),
            ...(sendSms ? ["sms"] : []),
        ];
        const failedChannels = expectedChannels.filter((channel) => {
            const delivery = Array.isArray(deliveryResult)
                ? deliveryResult.find((item: any) => item?.channel === channel)
                : null;
            return !delivery?.result;
        });

        if (failedChannels.length) {
            const deliveryError: any = new Error(`Security-alert delivery failed for channels: ${failedChannels.join(", ")}.`);
            deliveryError.statusCode = 502;
            throw deliveryError;
        }

        return this.sendSuccess(
            response,
            "Security-alert notification sent successfully",
            {
                recipient: {
                    name: recipient.name,
                    email: recipient.email || null,
                    phone: recipient.phone || null,
                },
                delivery: deliveryResult,
            },
        );
    };

    public ingest = async (request: Request, response: Response): Promise<any> => {
        const requestData = request.body || {};
        const context = requestData?.context || {};
        const normalizedContext = {
            scopeType: normalizeOptionalString(context?.scopeType),
            scopeValue: normalizeOptionalString(context?.scopeValue) || "unknown-scope",
            scopeCountry: normalizeOptionalString(context?.scopeCountry) || null,
            userUuid: normalizeOptionalString(context?.userUuid) || null,
            companyUuid: normalizeOptionalString(context?.companyUuid) || null,
            title: normalizeOptionalString(context?.title),
            summary: normalizeOptionalString(context?.summary),
            payload: {
                ...(context?.payload || {}),
                ...(requestData?.service
                    ? { source_service: String(requestData.service).trim() }
                    : {}),
            },
        };

        const alertResult =
            requestData?.mode === "metric"
                ? await AlertService.evaluateMetric(
                    requestData?.rule_key,
                    requestData?.measurements || [],
                    normalizedContext,
                )
                : await AlertService.ingestSignal(
                    requestData?.rule_key,
                    normalizedContext,
                );

        const shouldNotifyUser =
            typeof requestData?.notify_user === "boolean"
                ? requestData.notify_user
                : alertResult?.rule?.notifyUser;

        if (
            alertResult?.shouldNotify &&
            shouldNotifyUser &&
            normalizedContext.userUuid
        ) {
            CommonHelper.sendSecurityAlertNotification(
                alertResult.alert,
                normalizedContext.userUuid,
                {
                    actionPath:
                        normalizeOptionalString(requestData?.notification?.actionPath) ||
                        alertResult?.rule?.actionPath,
                    description: normalizeOptionalString(
                        requestData?.notification?.description,
                    ),
                    isSendEmail:
                        typeof requestData?.notification?.isSendEmail === "boolean"
                            ? requestData.notification.isSendEmail
                            : true,
                },
            ).catch((notificationError: any) => {
                console.error(
                    "AlertController ~ ingest ~ security alert notification failed:",
                    notificationError,
                );
            });
        }

        const result = {
            alert: alertResult?.alert,
            shouldNotify: alertResult?.shouldNotify,
            rule: alertResult?.rule
                ? {
                    key: alertResult.rule.key,
                    group: alertResult.rule.group,
                    actionPath: alertResult.rule.actionPath,
                    notifyUser: alertResult.rule.notifyUser || false,
                }
                : null,
        };

        return this.sendSuccess(response, "Alert ingested successfully", result);
    };
}
