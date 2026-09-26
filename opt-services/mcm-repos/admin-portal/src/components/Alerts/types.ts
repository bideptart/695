export type AlertFilterKey =
  | "severity"
  | "alert_group"
  | "status"
  | "company_uuid"
  | "user_uuid"
  | "date_from"
  | "date_to";

export type AlertFilters = Record<AlertFilterKey, string>;

export interface AlertEntity {
  name?: string | null;
  email?: string | null;
  uuid?: string | null;
}

export interface ActiveAlertBlock {
  action_type?: string | null;
  blocked_until?: string | null;
  scope_type?: string | null;
  scope_value?: string | null;
}

export interface AlertRecord {
  id?: number;
  uuid?: string | null;
  alert_key?: string | null;
  alert_group?: string | null;
  severity?: string | null;
  scope_type?: string | null;
  scope_value?: string | null;
  scope_country?: string | null;
  user_uuid?: string | null;
  company_uuid?: string | null;
  status?: string | null;
  title?: string | null;
  summary?: string | null;
  metric_value?: string | number | null;
  metric_unit?: string | null;
  threshold_value?: string | number | null;
  window_label?: string | null;
  dedupe_key?: string | null;
  first_seen_at?: string | null;
  last_seen_at?: string | null;
  acknowledged_at?: string | null;
  resolved_at?: string | null;
  acknowledged_by?: string | null;
  resolved_by?: string | null;
  active_block?: ActiveAlertBlock | null;
  payload?: unknown;
  user?: AlertEntity | null;
  company?: AlertEntity | null;
}

export interface AlertSummaryItem {
  severity?: string;
  alert_group?: string;
  count?: number | string;
}

export interface NormalizedAlertsResponse {
  data: AlertRecord[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  severitySummary: AlertSummaryItem[];
  groupSummary: AlertSummaryItem[];
  message: string;
}

export interface AlertRule {
  key: string;
  title?: string | null;
  description?: string | null;
  group?: string | null;
  alert_group?: string | null;
  scopeType?: string | null;
  scope_type?: string | null;
  metricUnit?: string | null;
  metric_unit?: string | null;
  mode?: string | null;
  action_type?: string | null;
  actionType?: string | null;
  notifyUser?: boolean | null;
  notify_user?: boolean | null;
  updatedAt?: string | null;
  updated_at?: string | null;
  alert_threshold_value: string | number;
  alert_interval_minutes: string | number;
  default_alert_threshold_value: string | number;
  default_alert_interval_minutes: string | number;
  action_threshold_value?: string | number | null;
  action_interval_minutes?: string | number | null;
  block_duration_minutes?: string | number | null;
  default_action_threshold_value?: string | number | null;
  default_action_interval_minutes?: string | number | null;
  default_block_duration_minutes?: string | number | null;
  [key: string]: unknown;
}

export interface AlertRuleUpdate {
  key: string;
  alert_threshold_value: number;
  alert_interval_minutes: number;
  default_alert_threshold_value: number;
  default_alert_interval_minutes: number;
  action_threshold_value: number | null;
  action_interval_minutes: number | null;
  block_duration_minutes: number | null;
  default_action_threshold_value: number | null;
  default_action_interval_minutes: number | null;
  default_block_duration_minutes: number | null;
}

export interface AlertRecipient {
  uuid: string;
  name: string;
  email: string;
  phone: string;
}
