"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class PaymentWebhook extends sequelize_1.Model {
}
PaymentWebhook.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    provider: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: false,
    },
    event_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    response: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    updated_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
}, {
    sequelize: database_1.sequelize,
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
});
exports.default = PaymentWebhook;
