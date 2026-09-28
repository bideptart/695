import { sequelize } from '@/config/database_sql';
import CommonHelper from '@/helpers/CommonHelper';
import { Model, DataTypes } from 'sequelize';
import { v4 } from 'uuid';
import { CreatedByEnum2, IUser, SocketStatusEnum, UserCreationAttributes } from './request/IUser';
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
    public extension!: number;
    public timezone!: string;
    public profile!: string;
    public device_token!: string;
    public device_type!: 'A' | 'I' | 'W' | 'D';
    public device_token_voip!: string;
    public lang!: 'en' | string;
    public status!: 'EXPIRED' | 'ACTIVE' | 'INACTIVE' | 'PENDING';
    public socket_status!: SocketStatusEnum;
    public holiday_start_date!: string | null;
    public holiday_end_date!: string | null;
    public settings!: string | object | null;
    public notification_settings!: string | object | null;
    public auto_recharge_setting!: string | object | null;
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
            "email": true,
            "socket": true,
            "sms": false,
            "push": false
        },
        "sms": {
            "email": false,
            "socket": true,
            "sms": false,
            "push": false
        },
        "forgot_password": {
            "email": true,
            "socket": false,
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

const defaultGreetingSettings = {

    "welcome_greeting": {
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
    "on_hold_music": {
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
        first_name: { type: DataTypes.STRING(20), allowNull: false },
        last_name: { type: DataTypes.STRING(20), allowNull: false },
        email: { type: DataTypes.STRING(60), allowNull: false, unique: true },
        password: { type: DataTypes.STRING(150), allowNull: true },
        job_title: { type: DataTypes.STRING(30), allowNull: true },
        phone: { type: DataTypes.STRING(15), allowNull: true },
        caller_id: { type: DataTypes.STRING(15), allowNull: true },
        extension: { type: DataTypes.INTEGER },
        timezone: { type: DataTypes.CHAR(30) },
        profile: { type: DataTypes.TEXT },
        device_token: { type: DataTypes.STRING(180) },
        device_type: { type: DataTypes.ENUM('A', 'I', 'W', 'D'), defaultValue: 'W' },
        device_token_voip: { type: DataTypes.STRING(200) },
        lang: { type: DataTypes.CHAR(2), defaultValue: 'en' },
        status: { type: DataTypes.ENUM('EXPIRED', 'ACTIVE', 'INACTIVE', 'PENDING'), defaultValue: 'PENDING' },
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


export default User;