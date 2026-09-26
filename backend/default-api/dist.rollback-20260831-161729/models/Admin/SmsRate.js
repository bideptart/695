"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.types = exports.services = void 0;
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
exports.services = ['CALL', 'BUNDLE', 'DID', 'SMS', 'FAX', 'MMS'];
exports.types = ['Mobile', 'Landline'];
class SmsRate extends sequelize_1.Model {
}
SmsRate.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
    },
    ratecard_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    service: {
        type: sequelize_1.DataTypes.ENUM("SMS", "FAX", "MMS"),
        allowNull: true,
        defaultValue: "SMS",
    },
    dialprefix: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: true,
    },
    destination: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    rate: {
        type: sequelize_1.DataTypes.DECIMAL(15, 4),
        allowNull: false,
    },
    // minutes: {
    //     type: DataTypes.INTEGER.UNSIGNED,
    //     allowNull: true,
    //     defaultValue: 0,
    // },
    // service: {
    //     type: DataTypes.ENUM(...services),
    //     allowNull: false,
    //     defaultValue: 'CALL',
    // },
    // call_type: {
    //     type: DataTypes.STRING(50),
    //     allowNull: false,
    //     defaultValue: 'Mobile',
    // },
    billingblock: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 60,
    },
    progressiveblock: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 60,
    },
    description: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    status: {
        type: sequelize_1.DataTypes.ENUM("A", "D"),
        allowNull: false,
        defaultValue: "A",
    },
    alpha2code: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    country_prefix: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: true,
    },
    country_name: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    type: {
        type: sequelize_1.DataTypes.ENUM("Landline", "Mobile"),
        allowNull: false,
        defaultValue: null,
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
    tableName: "sms_rates",
    timestamps: false,
});
exports.default = SmsRate;
