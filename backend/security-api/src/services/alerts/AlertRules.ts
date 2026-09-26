export type AlertSeverity = "SEV-3" | "SEV-1";
export type AlertStatus = "open" | "acknowledged" | "resolved" | "suppressed";
export type AlertScopeType =
  | "user"
  | "company"
  | "ip"
  | "device"
  | "card"
  | "phone"
  | "system";

export type AlertGroup =
  | "auth"
  | "otp"
  | "payment"
  | "messaging"
  | "voice"
  | "admin_security"
  | "platform";

export type AlertMetricUnit = "count" | "USD" | "ratio";
export type AlertMode = "signal" | "metric";
export type AlertActionType =
  | "login_block"
  | "sms_block"
  | "call_block"
  | "ai_block"
  | "billing_block"
  | "platform_block";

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

export const ALERT_SEVERITY_ORDER: Record<AlertSeverity, number> = {
  "SEV-3": 1,
  "SEV-1": 2,
};

export const ALERT_RULES: Record<string, AlertRuleDefinition> = {
  login_failure_velocity: {
    key: "login_failure_velocity",
    group: "auth",
    title: "Repeated admin login failures detected",
    description: "Repeated failed admin authentication attempts on the same scope.",
    metricUnit: "count",
    scopeType: "ip",
    mode: "signal",
    actionPath: "/alerts",
    notifyUser: false,
    alertThreshold: {
      value: 15,
      intervalMinutes: 15,
    },
    actionThreshold: {
      value: 15,
      intervalMinutes: 15,
      blockDurationMinutes: 15,
      actionType: "login_block",
    },
  },
  user_login_failure_velocity: {
    key: "user_login_failure_velocity",
    group: "auth",
    title: "Repeated customer login failures detected",
    description:
      "Repeated failed customer authentication attempts from the same source IP.",
    metricUnit: "count",
    scopeType: "ip",
    mode: "signal",
    actionPath: "/notifications",
    notifyUser: true,
    alertThreshold: {
      value: 3,
      intervalMinutes: 15,
    },
    actionThreshold: {
      value: 10,
      intervalMinutes: 15,
      blockDurationMinutes: 15,
      actionType: "login_block",
    },
  },
  otp_request_ip_velocity: {
    key: "otp_request_ip_velocity",
    group: "otp",
    title: "OTP requests from the same IP are unusually high",
    description:
      "The same source IP is requesting OTPs across one or more customer accounts too quickly.",
    metricUnit: "count",
    scopeType: "ip",
    mode: "signal",
    actionPath: "/alerts",
    notifyUser: false,
    alertThreshold: {
      value: 5,
      intervalMinutes: 10,
    },
    actionThreshold: {
      value: 10,
      intervalMinutes: 10,
      blockDurationMinutes: 30,
      actionType: "login_block",
    },
  },
  otp_verification_ip_velocity: {
    key: "otp_verification_ip_velocity",
    group: "otp",
    title: "OTP verification failures from the same IP are unusually high",
    description:
      "The same source IP is repeatedly failing OTP verification across one or more customer accounts.",
    metricUnit: "count",
    scopeType: "ip",
    mode: "signal",
    actionPath: "/alerts",
    notifyUser: false,
    alertThreshold: {
      value: 15,
      intervalMinutes: 15,
    },
    actionThreshold: {
      value: 15,
      intervalMinutes: 15,
      blockDurationMinutes: 15,
      actionType: "login_block",
    },
  },
  signup_duplicate_attempt: {
    key: "signup_duplicate_attempt",
    group: "auth",
    title: "Duplicate sign-up attempts detected",
    description: "The same phone or email is being reused in repeated sign-up attempts.",
    metricUnit: "count",
    scopeType: "phone",
    mode: "signal",
    actionPath: "/notifications",
    notifyUser: false,
    alertThreshold: {
      value: 2,
      intervalMinutes: 15,
    },
    actionThreshold: {
      value: 5,
      intervalMinutes: 60,
      blockDurationMinutes: 60,
      actionType: "login_block",
    },
  },
  signup_attempt_velocity: {
    key: "signup_attempt_velocity",
    group: "auth",
    title: "Sign-up attempts are unusually high",
    description:
      "A source IP is submitting sign-up attempts at a rate associated with scripted account creation.",
    metricUnit: "count",
    scopeType: "ip",
    mode: "signal",
    actionPath: "/alerts",
    notifyUser: false,
    alertThreshold: {
      value: 3,
      intervalMinutes: 60,
    },
    actionThreshold: {
      value: 10,
      intervalMinutes: 60,
      blockDurationMinutes: 60,
      actionType: "login_block",
    },
  },
  payment_failed_velocity: {
    key: "payment_failed_velocity",
    group: "payment",
    title: "Payment failures are spiking",
    description: "Repeated payment failures may indicate card testing or an integration issue.",
    metricUnit: "count",
    scopeType: "user",
    mode: "signal",
    actionPath: "/top-up",
    notifyUser: true,
    alertThreshold: {
      value: 3,
      intervalMinutes: 15,
    },
    actionThreshold: null,
  },
  payment_invalid_amount_velocity: {
    key: "payment_invalid_amount_velocity",
    group: "payment",
    title: "Invalid payment amount attempts from IP detected",
    description:
      "An IP submitted invalid wallet top-up amounts, which may indicate request tampering or scripted billing abuse.",
    metricUnit: "count",
    scopeType: "ip",
    mode: "signal",
    actionPath: "/billing",
    notifyUser: false,
    alertThreshold: {
      value: 1,
      intervalMinutes: 15,
    },
    actionThreshold: {
      value: 5,
      intervalMinutes: 15,
      blockDurationMinutes: 15,
      actionType: "billing_block",
    },
  },
  payment_success_velocity_new_account: {
    key: "payment_success_velocity_new_account",
    group: "payment",
    title: "New account payment velocity is high",
    description: "A newly created account is topping up more frequently than expected.",
    metricUnit: "count",
    scopeType: "user",
    mode: "metric",
    actionPath: "/top-up",
    notifyUser: true,
    alertThreshold: {
      value: 3,
      intervalMinutes: 60,
    },
    actionThreshold: null,
  },
  payment_amount_velocity_new_account: {
    key: "payment_amount_velocity_new_account",
    group: "payment",
    title: "New account payment amount is high",
    description: "A newly created account exceeded expected top-up spend for its age.",
    metricUnit: "USD",
    scopeType: "user",
    mode: "metric",
    actionPath: "/top-up",
    notifyUser: true,
    alertThreshold: {
      value: 15,
      intervalMinutes: 60,
    },
    actionThreshold: null,
  },
  payment_action_velocity: {
    key: "payment_action_velocity",
    group: "payment",
    title: "Payment action volume is unusually high",
    description:
      "A user is repeatedly invoking billing or payment endpoints at a rate associated with scripted abuse.",
    metricUnit: "count",
    scopeType: "user",
    mode: "signal",
    actionPath: "/billing",
    notifyUser: false,
    alertThreshold: {
      value: 5,
      intervalMinutes: 15,
    },
    actionThreshold: {
      value: 8,
      intervalMinutes: 15,
      blockDurationMinutes: 15,
      actionType: "billing_block",
    },
  },
  renewal_action_velocity: {
    key: "renewal_action_velocity",
    group: "payment",
    title: "Renewal action volume is unusually high",
    description:
      "A user is repeatedly invoking renewal endpoints at a rate associated with scripted billing abuse.",
    metricUnit: "count",
    scopeType: "user",
    mode: "signal",
    actionPath: "/billing",
    notifyUser: false,
    alertThreshold: {
      value: 8,
      intervalMinutes: 60,
    },
    actionThreshold: {
      value: 12,
      intervalMinutes: 60,
      blockDurationMinutes: 60,
      actionType: "billing_block",
    },
  },
  auto_recharge_failure_velocity: {
    key: "auto_recharge_failure_velocity",
    group: "payment",
    title: "Auto recharge is failing repeatedly",
    description: "Automatic wallet top-up attempts are failing and may require user action.",
    metricUnit: "count",
    scopeType: "user",
    mode: "signal",
    actionPath: "/billing/payment-method",
    notifyUser: true,
    alertThreshold: {
      value: 3,
      intervalMinutes: 15,
    },
    actionThreshold: null,
  },
  public_cron_trigger_velocity: {
    key: "public_cron_trigger_velocity",
    group: "platform",
    title: "Public cron trigger volume is unusually high",
    description:
      "A source IP is calling public cron trigger endpoints more frequently than expected.",
    metricUnit: "count",
    scopeType: "ip",
    mode: "signal",
    actionPath: "/alerts",
    notifyUser: false,
    alertThreshold: {
      value: 2,
      intervalMinutes: 15,
    },
    actionThreshold: {
      value: 3,
      intervalMinutes: 15,
      blockDurationMinutes: 15,
      actionType: "platform_block",
    },
  },
  sms_outbound_velocity: {
    key: "sms_outbound_velocity",
    group: "messaging",
    title: "Outbound SMS volume is unusually high",
    description:
      "A user is sending outbound SMS at a rate associated with SMS pumping or scripted abuse.",
    metricUnit: "count",
    scopeType: "user",
    mode: "signal",
    actionPath: "/messages",
    notifyUser: false,
    alertThreshold: {
      value: 50,
      intervalMinutes: 30,
    },
    actionThreshold: {
      value: 100,
      intervalMinutes: 30,
      blockDurationMinutes: 30,
      actionType: "sms_block",
    },
  },
  sms_delivery_failure_velocity: {
    key: "sms_delivery_failure_velocity",
    group: "messaging",
    title: "SMS delivery failures are spiking",
    description:
      "A user is generating repeated outbound SMS failures that may indicate pumping, blocked destinations, or provider issues.",
    metricUnit: "count",
    scopeType: "user",
    mode: "signal",
    actionPath: "/messages",
    notifyUser: false,
    alertThreshold: {
      value: 10,
      intervalMinutes: 30,
    },
    actionThreshold: {
      value: 20,
      intervalMinutes: 30,
      blockDurationMinutes: 30,
      actionType: "sms_block",
    },
  },
  call_outbound_velocity: {
    key: "call_outbound_velocity",
    group: "voice",
    title: "Outbound call volume is unusually high",
    description:
      "A user is placing outbound calls at a rate that may indicate toll fraud or automation.",
    metricUnit: "count",
    scopeType: "user",
    mode: "signal",
    actionPath: "/calling",
    notifyUser: false,
    alertThreshold: {
      value: 8,
      intervalMinutes: 15,
    },
    actionThreshold: {
      value: 20,
      intervalMinutes: 60,
      blockDurationMinutes: 60,
      actionType: "call_block",
    },
  },
  sip_auth_failure_velocity: {
    key: "sip_auth_failure_velocity",
    group: "voice",
    title: "SIP authentication failures detected",
    description:
      "Repeated SIP authentication failures may indicate credential stuffing or account takeover attempts.",
    metricUnit: "count",
    scopeType: "ip",
    mode: "signal",
    actionPath: "/alerts",
    notifyUser: false,
    alertThreshold: {
      value: 5,
      intervalMinutes: 15,
    },
    actionThreshold: null,
  },
};
