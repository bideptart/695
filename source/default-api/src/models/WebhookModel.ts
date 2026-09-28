import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "../config/database";
import { IWebhookInterface } from "./request/IWebhookInterface";

/* Optional attributes for creation (id is optional) */
interface WebhookAttributes extends Optional<IWebhookInterface, "id"> { }

class Webhook extends Model<IWebhookInterface, WebhookAttributes> implements IWebhookInterface {
    public id!: number;
    public response!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

Webhook.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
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
        tableName: "webhooks",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    },
);

export default Webhook;
