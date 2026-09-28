import secret from "@/config/secret";

interface SecurityAlertNotificationInput {
    recipient: {
        name: string;
        email?: string | null;
        phone?: string | null;
    };
    alert: any;
    title: string;
    description: string;
    actionUrl: string;
    sendEmail: boolean;
    sendSms: boolean;
    smsBody?: string | null;
}

const REQUEST_TIMEOUT_MS = 15000;

export class SecurityAlertNotificationDispatcher {
    public static async send(input: SecurityAlertNotificationInput) {
        const driver = String(secret.SECURITY_ALERT_EMAIL_DRIVER || "DIRECT").trim().toUpperCase();

        if (driver === "DIRECT") {
            return this.sendDirect(input);
        }

        if (driver === "MCM_MAIN") {
            return this.sendThroughMcmMain(input);
        }

        throw new Error(`Unsupported SECURITY_ALERT_EMAIL_DRIVER: ${secret.SECURITY_ALERT_EMAIL_DRIVER}`);
    }

    private static async sendDirect(input: SecurityAlertNotificationInput) {
        const notificationApiUrl = `${String(secret.NOTIFICATION_API_URL).replace(/\/$/, "")}/notification/send`;

        return this.postJson(notificationApiUrl, {
            notification_payload: {
                type: "security_alert",
                email_notification: input.sendEmail
                    ? {
                        service_type: "SMTP",
                        data: {
                            to: input.recipient.email,
                            subject: input.title,
                            body: "SECURITY_ALERT",
                            template: true,
                            data: {
                                subject: input.title,
                                body: input.description,
                                title: input.title,
                                description: input.description,
                                name: input.recipient.name || "Security Team",
                                severity: input.alert?.severity || "SEV-3",
                                action_url: input.actionUrl,
                            },
                        },
                    }
                    : undefined,
                sms_notification: input.sendSms
                    ? {
                        service_type: secret.SECURITY_ALERT_SMS_PROVIDER || "DIDWW",
                        data: {
                            to: input.recipient.phone,
                            body: input.smsBody,
                        },
                    }
                    : undefined,
            },
            notification_settings: {
                security_alert: {
                    email: input.sendEmail,
                    socket: false,
                    sms: input.sendSms,
                    push: false,
                },
            },
        });
    }

    private static async sendThroughMcmMain(input: SecurityAlertNotificationInput) {
        const mainApiUrl = String(secret.MAIN_API_URL || "").trim().replace(/\/$/, "");

        if (!mainApiUrl) {
            throw new Error("MAIN_API_URL is required when SECURITY_ALERT_EMAIL_DRIVER=MCM_MAIN");
        }

        return this.postJson(
            `${mainApiUrl}/internal/notifications/security-alert`,
            {
                company_uuid: input.alert?.company_uuid || input.alert?.company?.uuid || null,
                user_uuid: input.alert?.user_uuid || input.alert?.user?.uuid || null,
                action_url: input.actionUrl,
                notification_settings: {
                    security_alert: {
                        email: input.sendEmail,
                        socket: false,
                        sms: input.sendSms,
                        push: false,
                    },
                },
                sms_provider: secret.SECURITY_ALERT_SMS_PROVIDER || "DIDWW",
                sms_body: input.smsBody || null,
                recipient: input.recipient,
                alert: {
                    uuid: input.alert?.uuid || null,
                    title: input.title,
                    summary: input.description,
                    severity: input.alert?.severity || "SEV-3",
                },
            },
            {
                "x-secure-code": String(secret.PRIVATE_CALL_SECRET || "").trim(),
            },
        );
    }

    private static async postJson(url: string, payload: Record<string, any>, headers: Record<string, string> = {}) {
        const response = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...headers,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const responseText = await response.text();

        let responseBody: any = responseText;
        if (responseText) {
            try {
                responseBody = JSON.parse(responseText);
            } catch {
                responseBody = responseText;
            }
        }

        if (!response.ok || responseBody?.success === false) {
            throw new Error(`Security-alert notification request failed (${response.status}): ${responseText}`);
        }

        return responseBody;
    }
}
