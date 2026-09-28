import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { ISite, ISiteCreationAttributes } from "../interfaces/ISite";
import { v4 } from "uuid";
import Company from "./Company";
import User from "./User";
import DIDNumber from "./DIDNumber";
import { hasHtmlMarkup } from "@/utils/inputSecurity";


class Site extends Model<ISite, ISiteCreationAttributes> implements ISite {
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public name!: string;
    public address!: string;
    public city!: string;
    public state!: string;
    public country!: string;
    public postal_code!: string;
    public caller_id_type!: string;
    public caller_id_name!: string | null;
    public timezone!: string | null;
    // public time_format!: string | null;
    // public language!: string | null;
    // public greeting_language!: string | null;
    // public regional_format!: string | null;
    // public business_hour_type!: string | null;
    // public business_hour_value!: string | null;
    public is_default!: boolean;
    public created_at!: Date;
    public updated_at!: Date;
    public deleted_at!: Date | null;
}

// Initialize the model
Site.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            primaryKey: true,
            defaultValue: v4
        },
        company_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true
        },
        name: {
            type: DataTypes.STRING(50),
            allowNull: false,
            validate: {
                noHtmlMarkup(value: string) {
                    if (hasHtmlMarkup(value)) {
                        throw new Error("Site name cannot contain HTML markup.");
                    }
                },
            },
        },
        address: {
            type: DataTypes.STRING(100),
            allowNull: false,
        },
        city: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        state: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        country: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        postal_code: {
            type: DataTypes.STRING(10),
            allowNull: false,
        },
        caller_id_type: {
            type: DataTypes.ENUM('CUSTOM', 'MAIN', 'BLANK'),
            defaultValue: "CUSTOM",
        },
        caller_id_name: {
            type: DataTypes.STRING(15),
            allowNull: true,
        },
        timezone: {
            type: DataTypes.STRING(100),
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
            type: DataTypes.BOOLEAN,
            defaultValue: false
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
    },
    {
        sequelize,
        tableName: "sites",
        modelName: "Site",
        timestamps: true,
        paranoid: true,
        underscored: true,
        createdAt: 'created_at',  // Map the camelCase createdAt to snake_case
        updatedAt: 'updated_at',  // Map the camelCase updatedAt to snake_case
        deletedAt: 'deleted_at',  // Map the camelCase deletedAt to snake_case
    }
);

Site.belongsTo(Company, {
    foreignKey: 'company_uuid',
    targetKey: 'uuid', // Matches the sourceKey in Company.hasMany
    as: 'company',
});

DIDNumber.belongsTo(Site, {
    foreignKey: 'site_uuid',    // Column in DIDNumber
    targetKey: 'uuid',          // Column in Site
    as: 'site_data'             // Alias for included data
});



export default Site;
