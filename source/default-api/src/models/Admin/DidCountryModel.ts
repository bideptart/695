import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "@config/database";

enum PackageType {
    LOCAL_DID = 'LOCAL_DID',
    MOBILE_DID = 'MOBILE_DID',
    TOLLFREE_DID = 'TOLLFREE_DID',
}

const defaultPackagesCost = [
    { type: PackageType.LOCAL_DID, cost: 0.00 },
    { type: PackageType.MOBILE_DID, cost: 0.00 },
    { type: PackageType.TOLLFREE_DID, cost: 0.00 },
];

export interface IDidDetails {
    isAvailable: boolean;
    cost: number;
    docRequired: boolean;
    setupFee: number;
    regulatoryAction: string | null;
    regulatory_requirements: Array<Record<string, any>>;
}

const defaultLocalDetails: IDidDetails = {
    isAvailable: false,
    cost: 0.0,
    docRequired: false,
    setupFee: 0.0,
    regulatoryAction: null,
    regulatory_requirements: [],
};

const defaultTollFreeDetails: IDidDetails = {
    isAvailable: false,
    cost: 0.0,
    docRequired: true,
    setupFee: 0.0,
    regulatoryAction: null,
    regulatory_requirements: [],
};

export interface IDidCountryPackageCostAttributes {
    uuid?: string | null;
    country_code_iso3?: string | null;
    country_code_iso2?: string | null;
    country_name?: string | null;
    dial_code?: string | null;
    packages_cost?: JSON;
    local?: IDidDetails | null;
    toll_free?: IDidDetails | null;
    is_top_country?: boolean;
    display_order?: number;
    // needs_registration?: number | null;
    region?: string | null;
    status?: number | null;
    created_at: Date;
    updated_at: Date;
}
export interface DidCountryPackageCostCreationAttributes extends Optional<IDidCountryPackageCostAttributes, "uuid" | "created_at" | "updated_at"> { }

export class DidCountryPackageCostModel extends Model<IDidCountryPackageCostAttributes, DidCountryPackageCostCreationAttributes> implements IDidCountryPackageCostAttributes {
    public uuid?: string | null;
    public country_code_iso3?: string | null;
    public country_code_iso2?: string | null;
    public country_name?: string | null;
    public dial_code?: string | null;
    public packages_cost?: JSON;
    public local?: IDidDetails | null;
    public toll_free?: IDidDetails | null;
    public is_top_country?: boolean;
    public display_order?: number;
    // public needs_registration?: number | null;
    public region?: string | null;
    public status?: number | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

DidCountryPackageCostModel.init(
    {
        uuid: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            allowNull: false,
            primaryKey: true,
        },
        country_code_iso3: {
            type: DataTypes.STRING(30),
            allowNull: true,
        },
        country_code_iso2: {
            type: DataTypes.STRING(30),
            allowNull: true,
        },
        country_name: {
            type: DataTypes.STRING(30),
            allowNull: true,
        },
        dial_code: {
            type: DataTypes.STRING(5),
            allowNull: true,
        },
        packages_cost: {
            type: DataTypes.JSON,
            allowNull: true,
            defaultValue: defaultPackagesCost
        },
        local: {
            type: DataTypes.JSON,
            allowNull: false,
            defaultValue: defaultLocalDetails,
        },
        toll_free: {
            type: DataTypes.JSON,
            allowNull: false,
            defaultValue: defaultTollFreeDetails,
        },
        is_top_country: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        display_order: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        // needs_registration: {
        //     type: DataTypes.SMALLINT,
        //     allowNull: false,
        //     defaultValue: 0,
        // },
        region: {
            type: DataTypes.STRING(36),
            allowNull: true,
            defaultValue: null,
        },
        status: {
            type: DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 1,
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
    },
    {
        sequelize,
        tableName: "did_countries_package_cost",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    },
);

export default DidCountryPackageCostModel;
