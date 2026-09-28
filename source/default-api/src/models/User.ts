import { Model, DataTypes } from 'sequelize';
import { sequelize } from '../config/database'; // Assuming your database config is exported here
import { CreatedByEnum2, IUser, SocketStatusEnum, UserCreationAttributes } from '../interfaces/IUser';
import bcrypt from 'bcryptjs';
import { v4 } from 'uuid';
import Site from './Site';
import DIDNumber from './DIDNumber';
import Role from './Role';
import DeviceSecurity from './DeviceSecurityModel';
import Card from './Card';
import Company from './Company';
import CommonHelper from '@/helpers/CommonHelper';
import CustomRole from './CustomRole';
import Billing from './Billing';
import CompanyLicense from './CompanyLicense';
import DidCountryPackageCostModel from './Admin/DidCountryModel';
import PersonRemovalHooks from '@/services/PersonRemovalHooks';
class User extends Model<IUser, UserCreationAttributes> implements IUser {
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public site_uuid!: string;
    public role!: string;
    public role_uuid!: string;
    public custom_role_uuid!: string;
    public first_name!: string;
    public last_name!: string;
    public email!: string;
    public password!: string;
    public job_title!: string;
    public phone!: string;
    public caller_id!: string;
    /** Included numbers per seat (AG1.2, 2026-09-07): how many the plan grants and how many were claimed. */
    public did_entitlement_total!: number;
    public did_entitlement_used!: number;
    public extension!: number;
    public timezone!: string;
    public profile!: string;
    public device_token!: string;
    public device_type!: 'A' | 'I' | 'W' | 'D';
    public device_token_voip!: string;
    public lang!: 'en' | string;
    public status!: 'EXPIRED' | 'ACTIVE' | 'INACTIVE' | 'PENDING' | 'SUSPENDED';
    public socket_status!: SocketStatusEnum;
    public holiday_start_date!: string | null;
    public holiday_end_date!: string | null;
    public settings!: string | object | null;
    public notification_settings!: string | object | null;
    public auto_recharge_setting!: string | object | null;
    public low_balance_settings!: string | object | null;
    public greetings!: string | object | null;
    public call_forwarding!: string | object | null;
    public permission!: JSON | null;
    public otp!: string | null;
    public created_by!: CreatedByEnum2;
    public created_at!: Date;
    public updated_at!: Date;
    public last_login_at!: Date;
    public deleted_at!: Date | null;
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

User.init(
    {
        id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true },
        uuid: { type: DataTypes.STRING(36), allowNull: false, defaultValue: v4, primaryKey: true },
        company_uuid: { type: DataTypes.STRING(36), allowNull: true },
        site_uuid: { type: DataTypes.STRING(36), allowNull: true },
        role: { type: DataTypes.STRING(36), defaultValue: "ADMIN" },
        role_uuid: { type: DataTypes.STRING(36), allowNull: true },
        custom_role_uuid: { type: DataTypes.STRING(36), allowNull: true },
        first_name: { type: DataTypes.STRING(50), allowNull: false },
        last_name: { type: DataTypes.STRING(50), allowNull: false },
        email: { type: DataTypes.STRING(60), allowNull: false, unique: true },
        password: { type: DataTypes.STRING(150), allowNull: true },
        job_title: { type: DataTypes.STRING(30), allowNull: true },
        phone: { type: DataTypes.STRING(15), allowNull: true },
        caller_id: { type: DataTypes.STRING(15), allowNull: true },
        did_entitlement_total: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
        did_entitlement_used: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
        extension: { type: DataTypes.INTEGER },
        timezone: { type: DataTypes.CHAR(30) },
        profile: { type: DataTypes.TEXT },
        device_token: { type: DataTypes.STRING(180) },
        device_type: { type: DataTypes.ENUM('A', 'I', 'W', 'D'), defaultValue: 'W' },
        device_token_voip: { type: DataTypes.STRING(200) },
        lang: { type: DataTypes.CHAR(2), defaultValue: 'en' },
        /* SUSPENDED added 3 Sep 2026 (person states): login, API and the phone
           are all refused. The live column is widened on first use by
           services/PersonStateService.ts and by the migration of the same day. */
        status: { type: DataTypes.ENUM('EXPIRED', 'ACTIVE', 'INACTIVE', 'PENDING', 'SUSPENDED'), defaultValue: 'PENDING' },
        socket_status: { type: DataTypes.ENUM('online', 'holiday', 'away', 'busy', 'dnd'), defaultValue: 'online' },
        holiday_start_date: {
            type: DataTypes.STRING(30),
            allowNull: true,
        },
        holiday_end_date: {
            type: DataTypes.STRING(30),
            allowNull: true,
        },
        settings: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('settings');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        notification_settings: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('notification_settings');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
            defaultValue: defaultNotificationSettings
        },
        auto_recharge_setting: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('auto_recharge_setting');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
            defaultValue: defaultAutoRechargeSettings
        },
        low_balance_settings: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('low_balance_settings');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
            defaultValue: defaultLowBalanceSettings
        },
        greetings: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('greetings');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
            defaultValue: defaultGreetingSettings
        },

        call_forwarding: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('call_forwarding');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        permission: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('permission');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        created_by: { type: DataTypes.ENUM('ADMIN', 'COMPANY'), defaultValue: "COMPANY" },
        created_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
        updated_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
        last_login_at: { type: DataTypes.DATE, allowNull: true },
        deleted_at: { type: DataTypes.DATE, defaultValue: null },
    },
    {
        sequelize, // Instance of your Sequelize connection
        tableName: 'users',
        timestamps: true, // Automatically manage createdAt and updatedAt
        underscored: true,
        paranoid: true,
        hooks: {
            beforeSave: (user, options) => {
                if (user.phone) {
                    user.phone = CommonHelper.sanitizePhoneNumber(user.phone);
                }
            },
            /* A removed person loses their phone registration and their queue
               seats. Runs after the removal's transaction commits; best effort;
               never throws into the delete. See services/PersonRemovalHooks.ts. */
            afterBulkDestroy: (options) => {
                PersonRemovalHooks.afterBulkDestroy(options);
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

    }
);

User.hasOne(Site, {
    foreignKey: "uuid", // Foreign key in Site table
    sourceKey: "site_uuid", // Local key in User table
    as: "site", // Alias for the association
});

User.hasOne(Company, {
    foreignKey: "uuid", // Foreign key in Site table
    sourceKey: "company_uuid", // Local key in User table
    as: "company", // Alias for the association
});

Site.belongsTo(User, {
    foreignKey: "uuid", // Same foreign key as in hasOne
    targetKey: "site_uuid", // Corresponds to sourceKey in User
    as: "user", // Alias for the reverse association
});

User.hasMany(Billing, { foreignKey: 'user_uuid', as: 'billings' });
Billing.belongsTo(User, { foreignKey: 'user_uuid', as: 'user' });

User.belongsTo(Role, { foreignKey: "role_uuid", targetKey: "uuid", as: 'role_data', constraints: false });
User.belongsTo(CustomRole, { foreignKey: "custom_role_uuid", targetKey: "uuid", as: 'custom_role_data', constraints: false });

User.belongsTo(Site, { foreignKey: "site_uuid", targetKey: "uuid", as: 'site_detail', constraints: false, });

User.hasMany(DeviceSecurity, {
    foreignKey: "user_uuid",
    as: "devices",
    constraints: false, // Since foreign key is not enforced in the database
});

User.hasMany(DIDNumber, {
    foreignKey: "user_uuid",
    as: "assigned_did",
    constraints: false, // Since foreign key is not enforced in the database
});

User.hasOne(Card, {
    foreignKey: "user_uuid",
    as: "primary_card",
    constraints: false
});

User.hasOne(DIDNumber, {
    foreignKey: "did_number",
    sourceKey: "caller_id",
    as: "did_detail",
    constraints: false
});

User.hasMany(Billing, {
    foreignKey: "user_uuid",
    as: "last_billing",
    constraints: false
});

DIDNumber.belongsTo(User, {
    foreignKey: 'user_uuid',
    targetKey: 'uuid',
    as: 'user_details'
});

DIDNumber.belongsTo(User, { foreignKey: 'user_uuid', targetKey: 'uuid' });
DIDNumber.belongsTo(Site, { foreignKey: 'site_uuid', targetKey: 'uuid' });
DIDNumber.belongsTo(DidCountryPackageCostModel, { foreignKey: 'did_country', targetKey: 'country_name' });

CompanyLicense.belongsTo(User, {
    foreignKey: "user_uuid",
    targetKey: 'uuid',
    as: "user",
});

DeviceSecurity.belongsTo(User, {
    foreignKey: "user_uuid",
    as: "user_detail",
    constraints: false,
});

export default User;
