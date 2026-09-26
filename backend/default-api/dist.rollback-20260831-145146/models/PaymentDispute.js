"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class PaymentDispute extends sequelize_1.Model {
}
PaymentDispute.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    provider: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: false,
    },
    dispute_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    billing_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    payment_intent_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    charge_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    customer_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    event_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    event_type: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false,
    },
    status: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false,
        defaultValue: "unknown",
    },
    reason: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    case_type: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true,
    },
    amount: {
        type: sequelize_1.DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
    },
    currency: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: true,
    },
    due_by: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
    },
    closed_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
    },
    funds_withdrawn_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
    },
    funds_reinstated_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
    },
    raw_response: {
        type: sequelize_1.DataTypes.TEXT("long"),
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
    modelName: "PaymentDispute",
    tableName: "payment_disputes",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    indexes: [
        {
            unique: true,
            fields: ["provider", "dispute_id"],
            name: "unique_payment_dispute_provider_dispute",
        },
        {
            fields: ["company_uuid"],
            name: "idx_payment_disputes_company_uuid",
        },
        {
            fields: ["payment_intent_id"],
            name: "idx_payment_disputes_payment_intent_id",
        },
        {
            fields: ["charge_id"],
            name: "idx_payment_disputes_charge_id",
        },
    ],
});
exports.default = PaymentDispute;
