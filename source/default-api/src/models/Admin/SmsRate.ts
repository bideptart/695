import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "@config/database";

export const services = ['CALL', 'BUNDLE', 'DID', 'SMS', 'FAX', 'MMS'] as const;
export const types = ['Mobile', 'Landline'] as const;


export type ServiceType = typeof services[number];
export type TradeType = typeof types[number];
interface SmsRateAttributes {
    id?: number;
    uuid?: string;
    ratecard_uuid?: string;
    service?: "SMS" | "FAX" | "MMS" | null;
    dialprefix?: string;
    destination?: string;
    rate: number;
    billingblock: number;
    progressiveblock: number;
    description?: string;
    // minutes: number;
    // service: string;
    // call_type: string;
    status: "A" | "D";
    type?: "Landline" | "Mobile";
    alpha2code?: string;
    country_prefix?: string;
    country_name?: string;
    created_at?: Date;
    updated_at?: Date;
}

interface SmsRateCreationAttributes extends Optional<SmsRateAttributes, "id"> { }

class SmsRate extends Model<SmsRateAttributes, SmsRateCreationAttributes> implements SmsRateAttributes {
    public id!: number;
    public uuid!: string;
    public ratecard_uuid!: string;
    public service!: "SMS" | "FAX" | "MMS" | null;
    public dialprefix!: string;
    public destination!: string;
    public rate!: number;
    public billingblock!: number;
    public progressiveblock!: number;
    public description!: string;
    // public minutes!: number;
    // public service!: string;
    // public call_type!: string;
    public status!: "A" | "D";
    public type!: "Landline" | "Mobile";
    public alpha2code!: string;
    public country_prefix!: string;
    public country_name!: string;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

SmsRate.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            defaultValue: DataTypes.UUIDV4,
        },
        ratecard_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        service: {
            type: DataTypes.ENUM("SMS", "FAX", "MMS"),
            allowNull: true,
            defaultValue: "SMS",
        },
        dialprefix: {
            type: DataTypes.STRING(10),
            allowNull: true,
        },
        destination: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        rate: {
            type: DataTypes.DECIMAL(15, 4),
            allowNull: false,
        },
        // minutes: {
        //     type: DataTypes.INTEGER.UNSIGNED,
        //     allowNull: true,
        //     defaultValue: 0,
        // },
        // service: {
        //     type: DataTypes.ENUM(...services),
        //     allowNull: false,
        //     defaultValue: 'CALL',
        // },
        // call_type: {
        //     type: DataTypes.STRING(50),
        //     allowNull: false,
        //     defaultValue: 'Mobile',
        // },
        billingblock: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 60,
        },
        progressiveblock: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 60,
        },
        description: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        status: {
            type: DataTypes.ENUM("A", "D"),
            allowNull: false,
            defaultValue: "A",
        },
        alpha2code: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        country_prefix: {
            type: DataTypes.STRING(10),
            allowNull: true,
        },
        country_name: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        type: {
            type: DataTypes.ENUM("Landline", "Mobile"),
            allowNull: false,
            defaultValue: null,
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
        tableName: "sms_rates",
        timestamps: false,
    }
);

export default SmsRate;
