import { DataTypes, Model } from "sequelize";
import { sequelize } from "@/config/database";
import {
    AdminNotificationCreationAttributes,
    IAdminNotification,
} from "@/interfaces/Admin/IAdminNotification";

class AdminNotification extends Model<
    IAdminNotification,
    AdminNotificationCreationAttributes
> implements IAdminNotification {
    public id!: number;
    public uuid!: string | null;
    public title!: string | null;
    public description!: string | null;
    public role!: IAdminNotification["role"];
    public version!: string | null;
    public status!: IAdminNotification["status"];
    public publish_at!: Date | null;
    public dispatched_at!: Date | null;
    public created_at!: Date;
    public updated_at!: Date;
}

AdminNotification.init(
    {
        id: {
            type: DataTypes.BIGINT,
            autoIncrement: true,
            primaryKey: true,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
            defaultValue: DataTypes.UUIDV4,
        },
        title: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        description: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        role: {
            type: DataTypes.ENUM("GLOBAL", "ADMIN", "SUB-ADMIN", "MANAGER", "AGENT"),
            allowNull: true,
            defaultValue: "GLOBAL",
        },
        version: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        status: {
            type: DataTypes.ENUM("DRAFT", "PUBLISHED"),
            allowNull: true,
            defaultValue: "DRAFT",
        },
        publish_at: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        dispatched_at: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        updated_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
    },
    {
        sequelize,
        modelName: "AdminNotification",
        tableName: "admin_notifications",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        underscored: true,
        charset: "utf8mb4",
        collate: "utf8mb4_unicode_ci",
        indexes: [{ name: "uuid", fields: ["uuid"] }],
    },
);

export default AdminNotification;
