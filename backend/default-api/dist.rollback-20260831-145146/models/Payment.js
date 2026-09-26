"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class Payment extends sequelize_1.Model {
}
// Initialize the model
Payment.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, defaultValue: uuid_1.v4, unique: true },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        // references: {
        //   model: "users", // Assuming a 'users' table exists
        //   key: "uuid",
        // },
    },
    customer_id: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false,
    },
    payment_method_id: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false,
    },
    payment_intent_id: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false,
    },
    payment_status: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false,
    },
    amount: {
        type: sequelize_1.DataTypes.FLOAT, // Amount in the smallest unit (e.g., cents)
        allowNull: false,
    },
    currency: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false,
    },
    customer_email: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false,
    },
    type: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: false,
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
    deleted_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true
    }
}, {
    sequelize: database_1.sequelize, // Pass the Sequelize instance
    tableName: "payments",
    modelName: "Payment",
    timestamps: true,
    paranoid: false, // This option enables soft deletion, adding the `deleted_at` field
    underscored: true,
});
exports.default = Payment;
