"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const uuid_1 = require("uuid");
class Provider extends sequelize_1.Model {
}
Provider.init({
    providerID: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        defaultValue: () => (0, uuid_1.v4)(),
    },
    name: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true,
    },
    ratecard_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    failover_provider: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    domain: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true,
    },
    type: {
        type: sequelize_1.DataTypes.ENUM("CALL", "SMS"),
        allowNull: false,
        defaultValue: "CALL",
    },
    status: {
        type: sequelize_1.DataTypes.ENUM("A", "D"),
        allowNull: false,
        defaultValue: "A",
    },
    add_prefix: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: true,
    },
    remove_prefix: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: true,
    },
    request_mode: {
        type: sequelize_1.DataTypes.ENUM("SMPP", "HTTP"),
        allowNull: false,
        defaultValue: "HTTP",
    },
    host_ip_outbound: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    host_ip_inbound: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    provider_tech: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: true,
    },
    allow_codecs: {
        type: sequelize_1.DataTypes.STRING(200),
        allowNull: true,
    },
    calllimit: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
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
        allowNull: true,
    },
}, {
    sequelize: database_1.sequelize,
    tableName: "providers",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    paranoid: true,
    deletedAt: "deleted_at",
});
exports.default = Provider;
