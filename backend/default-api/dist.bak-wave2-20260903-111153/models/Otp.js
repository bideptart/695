"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class Otp extends sequelize_1.Model {
}
// Initialize the model
Otp.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
    },
    otp_receiver: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false
    },
    device_id: {
        type: sequelize_1.DataTypes.STRING(191),
        allowNull: false,
        defaultValue: "",
    },
    otp: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    verified: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0,
        validate: {
            isIn: [[0, 1]]
        }
    },
    login_attempt: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0,
    },
    expiry_time: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: null,
    },
    blocked_until: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
        defaultValue: null,
    },
    last_attempt_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
        defaultValue: null,
    },
}, {
    sequelize: database_1.sequelize,
    tableName: "otp",
    modelName: "Otp",
    timestamps: false,
    underscored: true,
});
exports.default = Otp;
