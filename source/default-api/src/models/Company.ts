import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { CompanyCreationAttributes, ICompany } from "../interfaces/ICompany";
import { v4 } from "uuid";
import Plan from "./Plan";
import CompanyLicense from "./CompanyLicense";
import DIDNumber from "./DIDNumber";
import WebsiteSettings from "./Admin/Organisation";
class Company
    extends Model<ICompany, CompanyCreationAttributes>
    implements ICompany {
    public id!: number;
    public uuid!: string;
    public name!: string;
    public db_name!: string;
    public plan_uuid!: string;
    public plan_duration!: number;
    public plan_start_date!: string | null;
    public plan_expiration_date!: string | null;
    public is_trial!: "Y" | "N";
    public plan_status!: "ACTIVE" | "EXPIRED" | "INACTIVE";
    public amount!: number | null;
    public address!: string | null;
    public city!: string | null;
    public state!: string | null;
    public country!: string | null;
    public postal_code!: string | null;
    public address_proofs!: string | null;
    public identity_proofs!: string | null;
    public licenses!: number;
    public call_duration!: number;
    public call_duration_used!: number;
    public toll_free_duration!: number;
    public toll_free_duration_used!: number;
    public extra_storage_space!: number;
    public extra_storage_renew_at!: string | null;
    public used_storage!: number;
    public credits!: number;
    public ai_message_free_reply!: number | null;
    public ai_call_free_minutes!: number | null;
    public free_sms!: number | null; // plan-sms-allowance
    public free_mms!: number | null;
    public allow_country!: any;
    public allow_sms_countries!: any;
    public allow_fax_countries!: any;
    public allow_did_countries!: any;
    public plan_features!: any;
    public purchase_plan_detail!: JSON | null;
    public stripe_token!: string | null;
    public payment_status!: number;
    public db_status!: number;
    public email_verified!: boolean;
    public payment_verified!: boolean;
    public free_did!: boolean;
    public plan_features_temp!: JSON | null;
    public created_at!: Date;
    public updated_at!: Date;
    public deleted_at!: Date | null;
    public plan!: Plan | null | undefined;
    public DiffDate!: Number;
    public website_uuid!: string;

    // You can add custom methods for your model here
}

// Initialize the model
Company.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: false,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            primaryKey: true,
            defaultValue: v4,
        },
        name: {
            type: DataTypes.STRING(100),
            allowNull: false,
        },
        db_name: {
            type: DataTypes.STRING(60),
            allowNull: false,
        },
        plan_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },
        plan_duration: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        plan_start_date: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        plan_expiration_date: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        is_trial: {
            type: DataTypes.ENUM("Y", "N"),
            defaultValue: "N",
        },
        plan_status: {
            type: DataTypes.ENUM("ACTIVE", "EXPIRED", "INACTIVE"),
            allowNull: true,
        },
        amount: {
            type: DataTypes.DECIMAL(15, 3),
            allowNull: true,
            defaultValue: 0.00,
        },
        address: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        city: {
            type: DataTypes.STRING(35),
            allowNull: true,
        },
        state: {
            type: DataTypes.STRING(35),
            allowNull: true,
        },
        country: {
            type: DataTypes.STRING(35),
            allowNull: true,
        },
        postal_code: {
            type: DataTypes.STRING(10),
            allowNull: true,
        },
        address_proofs: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        identity_proofs: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        licenses: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 1,
        },
        call_duration: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        call_duration_used: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        toll_free_duration: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        toll_free_duration_used: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        extra_storage_space: {
            type: DataTypes.INTEGER.UNSIGNED,
            allowNull: false,
            defaultValue: 0,
        },
        extra_storage_renew_at: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        used_storage: {
            type: DataTypes.INTEGER.UNSIGNED,
            allowNull: false,
            defaultValue: 0,
            comment: "(in GB) Not real time, update in a specific time span.",
        },
        credits: {
            type: DataTypes.DECIMAL(10, 4),
            allowNull: false,
            defaultValue: 0.0000,
        },
        ai_message_free_reply: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        ai_call_free_minutes: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        free_sms: { // plan-sms-allowance
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: null,
        },
        free_mms: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: null,
        },
        allow_country: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('allow_country');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        allow_sms_countries: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('allow_sms_countries');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        allow_fax_countries: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('allow_fax_countries');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        allow_did_countries: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('allow_did_countries');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        purchase_plan_detail: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        plan_features: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('plan_features');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            }
        },
        stripe_token: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        payment_status: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        db_status: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        email_verified: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false
        },
        payment_verified: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false
        },
        free_did: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false
        },
        plan_features_temp: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('plan_features_temp');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },

        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        updated_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        deleted_at: {
            type: DataTypes.DATE,
            allowNull: true,
        },
        website_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
            references: {
                model: WebsiteSettings,
                key: 'uuid',
            },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT', // Or CASCADE if you want deletions to propagate
        },
    },
    {
        sequelize, // Pass the Sequelize instance
        tableName: "companies",
        modelName: "Company",
        timestamps: true,
        paranoid: true,
        underscored: true,
    }
);

Company.hasOne(Plan, {
    foreignKey: "uuid",
    sourceKey: "plan_uuid",
    as: "plan",
});
// Company.belongsTo(Plan, {
//   foreignKey: 'plan_uuid',
//   targetKey: 'uuid', // Column in Plan
//   as: 'plan', // ✅ must match the include alias
// });


Company.hasMany(DIDNumber, {
    foreignKey: "company_uuid",  // <-- FK in DIDNumber
    sourceKey: "uuid",           // <-- PK in Company
    as: "did",
});


DIDNumber.belongsTo(Company, {
    foreignKey: 'company_uuid',    // Column in DIDNumber
    targetKey: 'uuid',          // Column in Site
    as: 'company_details'             // Alias for included data
});


Company.hasMany(CompanyLicense, {
    foreignKey: "company_uuid",
    as: "companyLicense",
});
// Company.hasMany(Site, {
//   foreignKey: "company_uuid",
//   sourceKey: "uuid",
//   as: "companyLicense",
// });


// A company belongs to a website setting
Company.belongsTo(WebsiteSettings, {
    foreignKey: "website_uuid", // column in Company
    targetKey: "uuid",                  // column in WebsiteSettings
    as: "websiteSettings",              // alias for eager loading
});

// A website setting can have many companies
WebsiteSettings.hasMany(Company, {
    foreignKey: "website_uuid",
    sourceKey: "uuid",
    as: "companies",
});
export default Company;
