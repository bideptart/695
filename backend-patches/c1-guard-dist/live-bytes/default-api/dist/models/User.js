"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database"); // Assuming your database config is exported here
const uuid_1 = require("uuid");
const Site_1 = __importDefault(require("./Site"));
const DIDNumber_1 = __importDefault(require("./DIDNumber"));
const Role_1 = __importDefault(require("./Role"));
const DeviceSecurityModel_1 = __importDefault(require("./DeviceSecurityModel"));
const Card_1 = __importDefault(require("./Card"));
const Company_1 = __importDefault(require("./Company"));
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const CustomRole_1 = __importDefault(require("./CustomRole"));
const Billing_1 = __importDefault(require("./Billing"));
const CompanyLicense_1 = __importDefault(require("./CompanyLicense"));
const DidCountryModel_1 = __importDefault(require("./Admin/DidCountryModel"));
const PersonRemovalHooks_1 = __importDefault(require("../services/PersonRemovalHooks"));
class User extends sequelize_1.Model {
}
const defaultNotificationSettings = {
    "notification_settings": {
        "voicemail": {
            "email": true,
            "socket": true,
            "sms": false,
            "push": false
        },
        "missed": {
            "email": false,
            "socket": true,
            "sms": false,
            "push": false
        },
        "sms": {
            "email": false,
            "socket": true,
            "sms": false,
            "push": false
        }
    }
};
const defaultAutoRechargeSettings = {
    "enabled": false,
    "threshold_amount": "0.00",
    "refill_amount": "0.00"
};
const defaultLowBalanceSettings = {
    "enabled": false,
    "on_amount": "0.00",
    "email_send": true
};
const defaultGreetingSettings = {
    "welcome": {
        "enabled": false,
        "value": ""
    },
    "voicemail": {
        "enabled": false,
        "value": ""
    },
    "ring_tone": {
        "enabled": false,
        "value": ""
    },
    "hold": {
        "enabled": false,
        "value": ""
    }
};
User.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, defaultValue: uuid_1.v4, primaryKey: true },
    company_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    site_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    role: { type: sequelize_1.DataTypes.STRING(36), defaultValue: "ADMIN" },
    role_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    custom_role_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    first_name: { type: sequelize_1.DataTypes.STRING(50), allowNull: false },
    last_name: { type: sequelize_1.DataTypes.STRING(50), allowNull: false },
    email: { type: sequelize_1.DataTypes.STRING(60), allowNull: false, unique: true },
    password: { type: sequelize_1.DataTypes.STRING(150), allowNull: true },
    job_title: { type: sequelize_1.DataTypes.STRING(30), allowNull: true },
    phone: { type: sequelize_1.DataTypes.STRING(15), allowNull: true },
    caller_id: { type: sequelize_1.DataTypes.STRING(15), allowNull: true },
    // AG1.2 Step 1 (2026-09-07) — per-seat included-DID entitlement.
    // Added here in the same change as migration
    // 20260907140000-add-did-entitlement-to-users.js. Without these the model
    // silently returns undefined for both, which reads as "no entitlement" and
    // makes every claim fail — exactly the model/migration drift ground rule 3
    // exists to prevent.
    did_entitlement_total: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
    did_entitlement_used: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    extension: { type: sequelize_1.DataTypes.INTEGER },
    timezone: { type: sequelize_1.DataTypes.CHAR(30) },
    profile: { type: sequelize_1.DataTypes.TEXT },
    device_token: { type: sequelize_1.DataTypes.STRING(180) },
    device_type: { type: sequelize_1.DataTypes.ENUM('A', 'I', 'W', 'D'), defaultValue: 'W' },
    device_token_voip: { type: sequelize_1.DataTypes.STRING(200) },
    lang: { type: sequelize_1.DataTypes.CHAR(2), defaultValue: 'en' },
    /* SUSPENDED added 3 Sep 2026 (person states): login, API and the phone
       are all refused. The live column is widened on first use by
       services/PersonStateService.ts and by the migration of the same day. */
    status: { type: sequelize_1.DataTypes.ENUM('EXPIRED', 'ACTIVE', 'INACTIVE', 'PENDING', 'SUSPENDED'), defaultValue: 'PENDING' },
    socket_status: { type: sequelize_1.DataTypes.ENUM('online', 'holiday', 'away', 'busy', 'dnd'), defaultValue: 'online' },
    holiday_start_date: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: true,
    },
    holiday_end_date: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: true,
    },
    settings: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('settings');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
    },
    notification_settings: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('notification_settings');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
        defaultValue: defaultNotificationSettings
    },
    auto_recharge_setting: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('auto_recharge_setting');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
        defaultValue: defaultAutoRechargeSettings
    },
    low_balance_settings: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('low_balance_settings');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
        defaultValue: defaultLowBalanceSettings
    },
    greetings: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('greetings');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
        defaultValue: defaultGreetingSettings
    },
    call_forwarding: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('call_forwarding');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
    },
    permission: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('permission');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
    },
    created_by: { type: sequelize_1.DataTypes.ENUM('ADMIN', 'COMPANY'), defaultValue: "COMPANY" },
    created_at: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updated_at: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    last_login_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    deleted_at: { type: sequelize_1.DataTypes.DATE, defaultValue: null },
}, {
    sequelize: database_1.sequelize, // Instance of your Sequelize connection
    tableName: 'users',
    timestamps: true, // Automatically manage createdAt and updatedAt
    underscored: true,
    paranoid: true,
    hooks: {
        beforeSave: (user, options) => {
            if (user.phone) {
                user.phone = CommonHelper_1.default.sanitizePhoneNumber(user.phone);
            }
        },
        /* A removed person loses their phone registration and their queue
           seats. Runs after the removal's transaction commits; best effort;
           never throws into the delete. See services/PersonRemovalHooks.ts. */
        afterBulkDestroy: (options) => {
            PersonRemovalHooks_1.default.afterBulkDestroy(options);
        },
    },
    indexes: [
        {
            unique: true,
            fields: ['company_uuid', 'extension'], // Composite unique index
        },
    ],
    defaultScope: {
        attributes: {
            exclude: ['password'] /* By default, DO NOT include password */
        }
    },
});
User.hasOne(Site_1.default, {
    foreignKey: "uuid", // Foreign key in Site table
    sourceKey: "site_uuid", // Local key in User table
    as: "site", // Alias for the association
});
User.hasOne(Company_1.default, {
    foreignKey: "uuid", // Foreign key in Site table
    sourceKey: "company_uuid", // Local key in User table
    as: "company", // Alias for the association
});
Site_1.default.belongsTo(User, {
    foreignKey: "uuid", // Same foreign key as in hasOne
    targetKey: "site_uuid", // Corresponds to sourceKey in User
    as: "user", // Alias for the reverse association
});
User.hasMany(Billing_1.default, { foreignKey: 'user_uuid', as: 'billings' });
Billing_1.default.belongsTo(User, { foreignKey: 'user_uuid', as: 'user' });
User.belongsTo(Role_1.default, { foreignKey: "role_uuid", targetKey: "uuid", as: 'role_data', constraints: false });
User.belongsTo(CustomRole_1.default, { foreignKey: "custom_role_uuid", targetKey: "uuid", as: 'custom_role_data', constraints: false });
User.belongsTo(Site_1.default, { foreignKey: "site_uuid", targetKey: "uuid", as: 'site_detail', constraints: false, });
User.hasMany(DeviceSecurityModel_1.default, {
    foreignKey: "user_uuid",
    as: "devices",
    constraints: false, // Since foreign key is not enforced in the database
});
User.hasMany(DIDNumber_1.default, {
    foreignKey: "user_uuid",
    as: "assigned_did",
    constraints: false, // Since foreign key is not enforced in the database
});
User.hasOne(Card_1.default, {
    foreignKey: "user_uuid",
    as: "primary_card",
    constraints: false
});
User.hasOne(DIDNumber_1.default, {
    foreignKey: "did_number",
    sourceKey: "caller_id",
    as: "did_detail",
    constraints: false
});
User.hasMany(Billing_1.default, {
    foreignKey: "user_uuid",
    as: "last_billing",
    constraints: false
});
DIDNumber_1.default.belongsTo(User, {
    foreignKey: 'user_uuid',
    targetKey: 'uuid',
    as: 'user_details'
});
DIDNumber_1.default.belongsTo(User, { foreignKey: 'user_uuid', targetKey: 'uuid' });
DIDNumber_1.default.belongsTo(Site_1.default, { foreignKey: 'site_uuid', targetKey: 'uuid' });
DIDNumber_1.default.belongsTo(DidCountryModel_1.default, { foreignKey: 'did_country', targetKey: 'country_name' });
CompanyLicense_1.default.belongsTo(User, {
    foreignKey: "user_uuid",
    targetKey: 'uuid',
    as: "user",
});
DeviceSecurityModel_1.default.belongsTo(User, {
    foreignKey: "user_uuid",
    as: "user_detail",
    constraints: false,
});
const ProfileSelfService_1 = require("../services/ProfileSelfService"); // CENTRAL_PROFILE_CREATION_V1
User.addHook("afterCreate", "central-profile-initial-event", async (user, options) => {
    await (0, ProfileSelfService_1.recordInitialProfile)({
        userUuid: String(user.uuid),
        tenantId: String(user.company_uuid),
        actorUuid: String(user.uuid),
        actorType: "service",
        transaction: (options && options.transaction) || null,
    });
});
exports.default = User;
