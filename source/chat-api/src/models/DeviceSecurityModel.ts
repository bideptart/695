import { Model, DataTypes } from "sequelize";
import sequelize from "@/config/databaseMySql";
import { IDeviceSecurityAttributes, DeviceSecurityAttributes } from "./request/IDeviceSecurityAttributes";

class DeviceSecurity extends Model<IDeviceSecurityAttributes, DeviceSecurityAttributes> implements IDeviceSecurityAttributes {
    public id!: number;
    public uuid!: string | null;
    public company_uuid: string | null;
    public user_uuid: string | null;
    public domain: string | null;
    public extension: string | null;
    public ip_address: string | null;
    public user_agent: string | null;
    public version: string | null;
    public token: string | null;
    public source: string | null;
    public device_id: string | null;
    public device_token: string | null;
    public device_type: "A" | "I" | "W" | "D";
    public device_token_voip: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;

    /* Exclude columns from API responses */
    public toJSON() {
        const attributes = { ...this.get() };
        delete attributes.id;
        return attributes;
    }
}

DeviceSecurity.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
        },
        uuid: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            allowNull: false,
            primaryKey: true,
        },
        company_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        domain: {
            type: DataTypes.STRING(150),
            allowNull: true,
        },
        extension: {
            type: DataTypes.STRING(6),
            allowNull: true,
        },
        ip_address: {
            type: DataTypes.STRING(11),
            allowNull: true,
        },
        user_agent: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        version: {
            type: DataTypes.STRING(6),
            allowNull: true,
        },
        token: {
            type: DataTypes.STRING(40),
            allowNull: true,
        },
        source: {
            type: DataTypes.ENUM("PHONE", "CONNECT"),
            allowNull: false,
            defaultValue: "CONNECT",
        },
        device_id: {
            type: DataTypes.STRING(40),
            allowNull: true,
        },
        device_token: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        device_type: {
            type: DataTypes.ENUM("A", "I", "W", "D"),
            allowNull: false,
            defaultValue: "W",
        },
        device_token_voip: {
            type: DataTypes.TEXT,
            allowNull: true,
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
        tableName: "devices_securities",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    },
);

export default DeviceSecurity;
