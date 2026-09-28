import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import {
    IPaymentWebhookAttributes,
    PaymentWebhookCreationAttributes,
} from "./request/IPaymentWebhookAttributes";

class PaymentWebhook
    extends Model<IPaymentWebhookAttributes, PaymentWebhookCreationAttributes>
    implements IPaymentWebhookAttributes
{
    public id!: number;
    public provider!: string;
    public event_id!: string;
    public response!: string | null;
    public created_at!: Date;
    public updated_at!: Date;
}

PaymentWebhook.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        provider: {
            type: DataTypes.STRING(30),
            allowNull: false,
        },
        event_id: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        response: {
            type: DataTypes.TEXT,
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
        modelName: "PaymentWebhook",
        tableName: "payment_webhooks",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        indexes: [
            {
                unique: true,
                fields: ["provider", "event_id"],
                name: "unique_payment_webhook_provider_event",
            },
        ],
    },
);

export default PaymentWebhook;
