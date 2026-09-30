export type AlertSeverity = "SEV-3" | "SEV-1";
export type AlertStatus = "open" | "acknowledged" | "resolved" | "suppressed";
export type AlertScopeType = "user" | "company" | "ip" | "device" | "card" | "phone" | "system";
export type AlertGroup = "auth" | "otp" | "payment" | "messaging" | "voice" | "admin_security" | "platform";
export type AlertMetricUnit = "count" | "USD" | "ratio";
export type AlertMode = "signal" | "metric";
export type AlertActionType = "login_block" | "sms_block" | "call_block" | "ai_block" | "billing_block" | "platform_block";
export interface AlertThresholdDefinition {
    value: number;
    intervalMinutes: number;
}
export interface AlertActionThresholdDefinition extends AlertThresholdDefinition {
    blockDurationMinutes: number;
    actionType: AlertActionType;
}
export interface AlertRuleDefinition {
    key: string;
    group: AlertGroup;
    title: string;
    description: string;
    metricUnit: AlertMetricUnit;
    scopeType: AlertScopeType;
    mode: AlertMode;
    alertThreshold: AlertThresholdDefinition;
    actionThreshold?: AlertActionThresholdDefinition | null;
    actionPath?: string;
    notifyUser?: boolean;
}
export declare const ALERT_SEVERITY_ORDER: Record<AlertSeverity, number>;
export declare const ALERT_RULES: Record<string, AlertRuleDefinition>;
