import { Optional } from "sequelize";

export type AdminNotificationRole =
    | "GLOBAL"
    | "ADMIN"
    | "SUB-ADMIN"
    | "MANAGER"
    | "AGENT";

export type AdminNotificationStatus = "DRAFT" | "PUBLISHED";

export interface IAdminNotification {
    id: number;
    uuid: string | null;
    title: string | null;
    description: string | null;
    role: AdminNotificationRole;
    version: string | null;
    status: AdminNotificationStatus;
    publish_at: Date | null;
    dispatched_at: Date | null;
    created_at: Date;
    updated_at: Date;
}

export type AdminNotificationCreationAttributes = Optional<
    IAdminNotification,
    | "id"
    | "uuid"
    | "title"
    | "description"
    | "role"
    | "version"
    | "status"
    | "publish_at"
    | "dispatched_at"
    | "created_at"
    | "updated_at"
>;

export type AdminNotificationUpdateAttributes = Partial<
    Pick<
        IAdminNotification,
        "title" | "description" | "role" | "version" | "status" | "publish_at"
    >
>;
