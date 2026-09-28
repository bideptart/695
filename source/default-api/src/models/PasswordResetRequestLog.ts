import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import {
    IPasswordResetRequestLogAttributes,
    PasswordResetRequestLogAttributes,
} from "./request/IPasswordResetRequestLogAttributes";

class PasswordResetRequestLog
    extends Model<
        IPasswordResetRequestLogAttributes,
        PasswordResetRequestLogAttributes
    >
    implements IPasswordResetRequestLogAttributes
{
    public id!: number;
    public user_uuid!: string;
    public email!: string;
    public type!: string;
    public created_at!: Date;
    public updated_at!: Date;
}

PasswordResetRequestLog.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },
        email: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        type: {
            type: DataTypes.STRING(50),
            allowNull: false,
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
        modelName: "PasswordResetRequestLog",
        tableName: "password_reset_request_logs",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        indexes: [
            {
                fields: ["user_uuid", "created_at"],
            },
            {
                fields: ["email", "created_at"],
            },
        ],
    },
);

export default PasswordResetRequestLog;
