import secret from "@/config/secret";
import { AlertRecipientService } from "@/services/AlertRecipientService";
import { SecurityAlertNotificationDispatcher } from "@/services/SecurityAlertNotificationDispatcher";

interface OperatorAlertNotificationInput {
    alert: any;
    shouldNotify: boolean;
    actionTriggered?: boolean;
    blockedUntil?: string | null;
}

export class OperatorAlertNotificationService {
    public static async notify(input: OperatorAlertNotificationInput) {
        if (!input?.shouldNotify || !input?.alert) {
            return;
        }

        const recipients = await AlertRecipientService.list();
        if (!recipients.length) {
            return;
        }

        const shouldSendSms = Boolean(input.actionTriggered || input.blockedUntil);
        const results = await Promise.allSettled(
            recipients.map((recipient) =>
                this.sendToRecipient(
                    recipient,
                    input.alert,
                    shouldSendSms,
                    input.blockedUntil,
                ),
            ),
        );
        const failures = results.filter((result) => result.status === "rejected");

        failures.forEach((failure: any) => {
            console.error(
                "[OperatorAlertNotificationService] recipient notification failed",
                failure.reason,
            );
        });

        if (failures.length) {
            throw new Error(
                `${failures.length} of ${recipients.length} operator notifications failed`,
            );
        }

        return results.map((result: any) => result.value);
    }

    private static async sendToRecipient(
        recipient: { name: string; email?: string | null; phone?: string | null },
        alert: any,
        shouldSendSms: boolean,
        blockedUntil?: string | null,
    ) {
        const hasEmail = Boolean(recipient.email);
        const hasSms = Boolean(shouldSendSms && recipient.phone);
        const recipientLabel = this.buildRecipientLabel(recipient);

        if (!hasEmail && !hasSms) {
            return {
                skipped: true,
                recipient: recipientLabel,
            };
        }

        const title = String(alert?.title || "Security alert").trim();
        const description = String(alert?.summary || "A security alert needs review.").trim();
        const alertUrl = String(secret.SECURITY_ALERT_DASHBOARD_URL || "").trim();
        const channels = [
            ...(hasEmail ? ["email"] : []),
            ...(hasSms ? ["sms"] : []),
        ];

        await SecurityAlertNotificationDispatcher.send({
            recipient: {
                name: recipient.name || "Security Team",
                email: recipient.email || null,
                phone: recipient.phone || null,
            },
            alert,
            title,
            description,
            actionUrl: alertUrl,
            sendEmail: hasEmail,
            sendSms: hasSms,
            smsBody: hasSms
                ? this.buildSmsBody(title, alert, blockedUntil)
                : null,
        });

        return {
            recipient: recipientLabel,
            channels,
        };
    }

    private static buildSmsBody(
        title: string,
        alert: any,
        blockedUntil?: string | null,
    ) {
        const baseMessage = `${title} | ${alert?.severity || "SEV-3"} | scope ${alert?.scope_type || "n/a"}:${alert?.scope_value || "n/a"}`;

        if (!blockedUntil) {
            return baseMessage;
        }

        return `${baseMessage} | blocked until ${blockedUntil}`;
    }

    private static buildRecipientLabel(recipient: {
        name: string;
        email?: string | null;
        phone?: string | null;
    }) {
        return {
            name: recipient?.name || "Unknown",
            email: recipient?.email || null,
            phone: recipient?.phone || null,
        };
    }
}
