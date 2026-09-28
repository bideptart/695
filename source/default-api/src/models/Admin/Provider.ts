import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "@config/database";
import { v4 as uuidv4 } from "uuid";

interface ProviderAttributes {
    providerID?: number;
    uuid: string;
    name?: string;
    ratecard_uuid?: string;
    failover_provider?: string;
    domain?: string;
    type: "CALL" | "SMS";
    status: "A" | "D";
    add_prefix?: string;
    remove_prefix?: string;
    request_mode: "SMPP" | "HTTP";
    host_ip_outbound?: string;
    host_ip_inbound?: string;
    provider_tech?: string;
    allow_codecs?: string;
    calllimit?: number;
    created_at?: Date;
    updated_at?: Date;
    deleted_at?: Date | null;
}

interface ProviderCreationAttributes extends Optional<ProviderAttributes, "providerID" | "uuid"> { }

class Provider extends Model<ProviderAttributes, ProviderCreationAttributes> implements ProviderAttributes {
    public providerID!: number;
    public uuid!: string;
    public name?: string;
    public ratecard_uuid?: string;
    public failover_provider?: string;
    public domain?: string;
    public type!: "CALL" | "SMS";
    public status!: "A" | "D";
    public add_prefix?: string;
    public remove_prefix?: string;
    public request_mode!: "SMPP" | "HTTP";
    public host_ip_outbound?: string;
    public host_ip_inbound?: string;
    public provider_tech?: string;
    public allow_codecs?: string;
    public calllimit?: number;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
    public readonly deleted_at!: Date | null;
}

Provider.init(
    {
        providerID: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            defaultValue: () => uuidv4(),
        },
        name: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        ratecard_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        failover_provider: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        domain: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        type: {
            type: DataTypes.ENUM("CALL", "SMS"),
            allowNull: false,
            defaultValue: "CALL",
        },
        status: {
            type: DataTypes.ENUM("A", "D"),
            allowNull: false,
            defaultValue: "A",
        },
        add_prefix: {
            type: DataTypes.STRING(20),
            allowNull: true,
        },
        remove_prefix: {
            type: DataTypes.STRING(20),
            allowNull: true,
        },
        request_mode: {
            type: DataTypes.ENUM("SMPP", "HTTP"),
            allowNull: false,
            defaultValue: "HTTP",
        },
        host_ip_outbound: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        host_ip_inbound: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        provider_tech: {
            type: DataTypes.STRING(10),
            allowNull: true,
        },
        allow_codecs: {
            type: DataTypes.STRING(200),
            allowNull: true,
        },
        calllimit: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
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
        tableName: "providers",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        paranoid: true,
        deletedAt: "deleted_at",
    }
);

export default Provider;
