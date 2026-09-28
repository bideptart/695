import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "@config/database";

export const services = ['CALL', 'BUNDLE', 'DID', 'SMS'] as const;
export const types = ['Buy', 'Sell'] as const;


export type ServiceType = typeof services[number];
export type TradeType = typeof types[number];
interface CallRateAttributes {
    id?: number;
    uuid?: string;
    ratecard_uuid?: string;
    dialprefix?: string;
    destination?: string;
    country_name: string | null;
    country_prefix: string | null;
    alpha2code?: string | null;
    rate: number;
    billingblock?: number;
    progressiveblock?: number;
    description?: string;
    // minutes: number;
    // service: string;
    // call_type: string;
    status: "A" | "D";
    type?: "Landline" | "Mobile";
    created_at?: Date;
    updated_at?: Date;
}

interface CallRateCreationAttributes extends Optional<CallRateAttributes, 'id' | 'status'> { }

class CallRate extends Model<CallRateAttributes, CallRateCreationAttributes> implements CallRateAttributes {
    public id!: number;
    public uuid!: string;
    public ratecard_uuid!: string;
    public dialprefix!: string;
    public destination!: string;
    public country_name!: string | null;
    public country_prefix!: string | null;
    public alpha2code!: string | null;
    public rate!: number;
    public billingblock!: number;
    public progressiveblock!: number;
    public description!: string;
    // public minutes!: number;
    // public service!: string;
    // public call_type!: string;
    public status!: "A" | "D";
    public type!: "Landline" | "Mobile";
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

CallRate.init(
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
        dialprefix: {
            type: DataTypes.STRING(10),
            allowNull: true,
        },
        destination: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        country_name: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        country_prefix: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        alpha2code: {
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
            defaultValue: 60,
            allowNull: false,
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
        tableName: "call_rates",
        timestamps: false,
    }
);

export default CallRate;
