"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const User_1 = __importDefault(require("./User"));
const Site_1 = __importDefault(require("./Site"));
const Company_1 = __importDefault(require("./Company"));
class DeletedDIDNumber extends sequelize_1.Model {
}
DeletedDIDNumber.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        unique: true,
        allowNull: true,
        primaryKey: true,
        defaultValue: uuid_1.v4,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    site_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    did_order_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    did_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    package_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    identity_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    identity_address_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    created_by: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    did_number: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: false,
    },
    did_country: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    did_city: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true,
    },
    did_state: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true,
    },
    did_name: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: true,
    },
    buy_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    renewal_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    monthly_cost: {
        type: sequelize_1.DataTypes.DECIMAL(10, 3),
        allowNull: false,
        defaultValue: 0.0,
    },
    setup_cost: {
        type: sequelize_1.DataTypes.DECIMAL(10, 3),
        allowNull: false,
        defaultValue: 0.0,
    },
    type: {
        type: sequelize_1.DataTypes.ENUM("F", "P", "A"),
        allowNull: false,
        defaultValue: "F",
        comment: "F=>FREE, P=>PAID, A=>ASSIGNED",
    },
    did_type: {
        type: sequelize_1.DataTypes.ENUM("N", "L", "T", "M"),
        allowNull: false,
        defaultValue: "L",
        comment: "N=>NATIONAL, L=>LOCAL, T=>TOLLFREE, M=>MOBILE",
    },
    forward_call_actions: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    outgoing_call_recording: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true
    },
    settings: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    features: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    verification_status: {
        type: sequelize_1.DataTypes.ENUM,
        values: ["awaiting", "pending", "rejected", "approved"],
        defaultValue: "awaiting",
    },
    status: {
        type: sequelize_1.DataTypes.ENUM,
        values: ["A", "D"],
        defaultValue: "A",
    },
    did_status_response: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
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
    modelName: "DeletedDIDNumber",
    tableName: "deleted_did_numbers",
    timestamps: true,
    underscored: true
});
DeletedDIDNumber.belongsTo(Site_1.default, {
    foreignKey: "site_uuid",
    targetKey: "uuid",
    as: "site_data",
});
DeletedDIDNumber.belongsTo(Company_1.default, {
    foreignKey: "company_uuid",
    targetKey: "uuid",
    as: "company_details",
});
DeletedDIDNumber.belongsTo(User_1.default, {
    foreignKey: "user_uuid",
    targetKey: "uuid",
    as: "user_details",
});
exports.default = DeletedDIDNumber;
