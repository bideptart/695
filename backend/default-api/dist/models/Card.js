"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class Card extends sequelize_1.Model {
}
// Initialize the model
Card.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        allowNull: false,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        primaryKey: true,
        defaultValue: uuid_1.v4,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    card_id: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    payment_method_id: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    amount: {
        type: sequelize_1.DataTypes.DECIMAL(10, 3),
        allowNull: true,
    },
    last4: {
        type: sequelize_1.DataTypes.SMALLINT,
        allowNull: true,
    },
    exp_month: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    exp_year: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    brand: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    is_primary: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0, // Default to secondary
    },
    last_used: {
        type: sequelize_1.DataTypes.DATE,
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
    }
}, {
    sequelize: database_1.sequelize,
    tableName: "cards",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = Card;
