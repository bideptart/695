"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class PaymentMethod extends sequelize_1.Model {
}
// Initialize the model
PaymentMethod.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, defaultValue: uuid_1.v4 },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        references: {
            model: "users", // Assuming a 'users' table exists
            key: "uuid",
        },
    },
    stripe_payment_method_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    type: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    last4: {
        type: sequelize_1.DataTypes.STRING(4),
        allowNull: false,
    },
    card_brand: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    expiry_month: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
    },
    expiry_year: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
    },
    is_default: {
        type: sequelize_1.DataTypes.BOOLEAN,
        defaultValue: false,
        allowNull: false,
    },
    created_at: "",
    updated_at: "",
}, {
    sequelize: database_1.sequelize, // Pass the Sequelize instance
    tableName: "payment_methods",
    modelName: "PaymentMethod",
    timestamps: true,
    paranoid: false, // This option enables soft deletion, adding the `deleted_at` field
    underscored: true,
});
exports.default = PaymentMethod;
