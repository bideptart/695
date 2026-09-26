"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class Tier extends sequelize_1.Model {
}
// Initialize the model
Tier.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
    },
    queue: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false
    },
    agent: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false
    },
    state: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: false,
    },
    level: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0,
    },
    position: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0,
    }
}, {
    sequelize: database_1.sequelize,
    tableName: "tiers",
    modelName: "Tier",
    timestamps: false,
    underscored: true,
});
exports.default = Tier;
