"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
class RateCard extends sequelize_1.Model {
}
RateCard.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false
    },
    name: {
        type: sequelize_1.DataTypes.STRING(40),
        allowNull: false,
    },
    service: {
        type: sequelize_1.DataTypes.ENUM("SMS", "CALL", "DID", "FAX", "MMS"),
        allowNull: false,
        defaultValue: "CALL",
    },
    type: {
        type: sequelize_1.DataTypes.ENUM("Buy", "Sell"),
        allowNull: true,
        defaultValue: "Sell",
    },
    total_rates: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
    },
    created_by: {
        type: sequelize_1.DataTypes.STRING(36),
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
    tableName: "ratecards",
    timestamps: false,
});
exports.default = RateCard;
