export type NotificationRole =
  | "GLOBAL"
  | "ADMIN"
  | "SUB-ADMIN"
  | "MANAGER"
  | "AGENT";

export type NotificationStatus = "DRAFT" | "PUBLISHED";

export interface NotificationRecord {
  uuid: string;
  title: string;
  description: string;
  role: NotificationRole;
  version: string;
  status: NotificationStatus;
  publish_at?: string;
  published_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface NotificationInput {
  title: string;
  description: string;
  role: NotificationRole;
  version: string;
  status: NotificationStatus;
  publish_at?: string;
}

export interface NotificationListPayload {
  page?: number;
  limit?: number;
  search?: string;
  filter?: Array<{ key: string; value: string }>;
}

export interface NormalizedNotificationList {
  data: NotificationRecord[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  message: string;
}
