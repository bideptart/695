"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const Company_1 = __importDefault(require("./Company"));
const DIDNumber_1 = __importDefault(require("./DIDNumber"));
const inputSecurity_1 = require("../utils/inputSecurity");
class Site extends sequelize_1.Model {
}
// Initialize the model
Site.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        allowNull: false,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        primaryKey: true,
        defaultValue: uuid_1.v4
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true
    },
    name: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
        validate: {
            noHtmlMarkup(value) {
                if ((0, inputSecurity_1.hasHtmlMarkup)(value)) {
                    throw new Error("Site name cannot contain HTML markup.");
                }
            },
        },
    },
    address: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false,
    },
    city: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    state: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    country: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    postal_code: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: false,
    },
    caller_id_type: {
        type: sequelize_1.DataTypes.ENUM('CUSTOM', 'MAIN', 'BLANK'),
        defaultValue: "CUSTOM",
    },
    caller_id_name: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: true,
    },
    timezone: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    // time_format: {
    //     type: DataTypes.STRING(10),
    //     allowNull: true,
    // },
    // language: {
    //     type: DataTypes.STRING(10),
    //     allowNull: true,
    // },
    // greeting_language: {
    //     type: DataTypes.STRING(10),
    //     allowNull: true,
    // },
    // regional_format: {
    //     type: DataTypes.STRING(10),
    //     allowNull: true,
    // },
    // business_hour_type: {
    //     type: DataTypes.STRING(10),
    //     allowNull: true,
    // },
    // business_hour_value: {
    //     type: DataTypes.TEXT(),
    //     allowNull: true,
    // },
    is_default: {
        type: sequelize_1.DataTypes.BOOLEAN,
        defaultValue: false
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
    tableName: "sites",
    modelName: "Site",
    timestamps: true,
    paranoid: true,
    underscored: true,
    createdAt: 'created_at', // Map the camelCase createdAt to snake_case
    updatedAt: 'updated_at', // Map the camelCase updatedAt to snake_case
    deletedAt: 'deleted_at', // Map the camelCase deletedAt to snake_case
});
Site.belongsTo(Company_1.default, {
    foreignKey: 'company_uuid',
    targetKey: 'uuid', // Matches the sourceKey in Company.hasMany
    as: 'company',
});
DIDNumber_1.default.belongsTo(Site, {
    foreignKey: 'site_uuid', // Column in DIDNumber
    targetKey: 'uuid', // Column in Site
    as: 'site_data' // Alias for included data
});
exports.default = Site;
