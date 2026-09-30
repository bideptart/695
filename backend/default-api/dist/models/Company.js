"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const Plan_1 = __importDefault(require("./Plan"));
const CompanyLicense_1 = __importDefault(require("./CompanyLicense"));
const DIDNumber_1 = __importDefault(require("./DIDNumber"));
const Organisation_1 = __importDefault(require("./Admin/Organisation"));
class Company extends sequelize_1.Model {
}
// Initialize the model
Company.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: false,
        allowNull: false,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        primaryKey: true,
        defaultValue: uuid_1.v4,
    },
    name: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false,
    },
    db_name: {
        type: sequelize_1.DataTypes.STRING(60),
        allowNull: false,
    },
    plan_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    plan_duration: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
    },
    plan_start_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    plan_expiration_date: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    is_trial: {
        type: sequelize_1.DataTypes.ENUM("Y", "N"),
        defaultValue: "N",
    },
    plan_status: {
        type: sequelize_1.DataTypes.ENUM("ACTIVE", "EXPIRED", "INACTIVE"),
        allowNull: true,
    },
    amount: {
        type: sequelize_1.DataTypes.DECIMAL(15, 3),
        allowNull: true,
        defaultValue: 0.00,
    },
    address: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    city: {
        type: sequelize_1.DataTypes.STRING(35),
        allowNull: true,
    },
    state: {
        type: sequelize_1.DataTypes.STRING(35),
        allowNull: true,
    },
    country: {
        type: sequelize_1.DataTypes.STRING(35),
        allowNull: true,
    },
    postal_code: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: true,
    },
    address_proofs: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    identity_proofs: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    licenses: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
    },
    call_duration: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    call_duration_used: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    toll_free_duration: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    toll_free_duration_used: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    extra_storage_space: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
    },
    extra_storage_renew_at: {
        type: sequelize_1.DataTypes.DATEONLY,
        allowNull: true,
    },
    used_storage: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        comment: "(in GB) Not real time, update in a specific time span.",
    },
    credits: {
        type: sequelize_1.DataTypes.DECIMAL(10, 4),
        allowNull: false,
        defaultValue: 0.0000,
    },
    ai_message_free_reply: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
    },
    ai_call_free_minutes: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
    },
    free_sms: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: null,
    },
    free_mms: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
        defaultValue: null,
    },
    allow_country: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('allow_country');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    allow_sms_countries: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('allow_sms_countries');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    allow_fax_countries: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('allow_fax_countries');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    allow_did_countries: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('allow_did_countries');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    purchase_plan_detail: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    plan_features: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('plan_features');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        }
    },
    stripe_token: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    payment_status: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    db_status: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
    },
    email_verified: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
    },
    payment_verified: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
    },
    free_did: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
    },
    plan_features_temp: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('plan_features_temp');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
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
    website_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
        references: {
            model: Organisation_1.default,
            key: 'uuid',
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT', // Or CASCADE if you want deletions to propagate
    },
}, {
    sequelize: database_1.sequelize, // Pass the Sequelize instance
    tableName: "companies",
    modelName: "Company",
    timestamps: true,
    paranoid: true,
    underscored: true,
});
Company.hasOne(Plan_1.default, {
    foreignKey: "uuid",
    sourceKey: "plan_uuid",
    as: "plan",
});
// Company.belongsTo(Plan, {
//   foreignKey: 'plan_uuid',
//   targetKey: 'uuid', // Column in Plan
//   as: 'plan', // ✅ must match the include alias
// });
Company.hasMany(DIDNumber_1.default, {
    foreignKey: "company_uuid", // <-- FK in DIDNumber
    sourceKey: "uuid", // <-- PK in Company
    as: "did",
});
DIDNumber_1.default.belongsTo(Company, {
    foreignKey: 'company_uuid', // Column in DIDNumber
    targetKey: 'uuid', // Column in Site
    as: 'company_details' // Alias for included data
});
Company.hasMany(CompanyLicense_1.default, {
    foreignKey: "company_uuid",
    as: "companyLicense",
});
// Company.hasMany(Site, {
//   foreignKey: "company_uuid",
//   sourceKey: "uuid",
//   as: "companyLicense",
// });
// A company belongs to a website setting
Company.belongsTo(Organisation_1.default, {
    foreignKey: "website_uuid", // column in Company
    targetKey: "uuid", // column in WebsiteSettings
    as: "websiteSettings", // alias for eager loading
});
// A website setting can have many companies
Organisation_1.default.hasMany(Company, {
    foreignKey: "website_uuid",
    sourceKey: "uuid",
    as: "companies",
});
exports.default = Company;
