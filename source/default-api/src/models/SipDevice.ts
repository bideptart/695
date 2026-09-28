/* sip_devices: one row per physical desk phone (Yealink, Poly).
 *
 * Main database, beside `users`, because the switch's directory lookup joins
 * users to companies there and will look this table up the same way. NOT a
 * tenant table: tenant migrations are never re-applied to existing tenants.
 *
 * The table is created on first use by SipDeviceService.ensureTable (same
 * pattern as user_invites) and by migrations/20260907160000-create-sip-devices-table.js.
 */

import { DataTypes, Model } from "sequelize";
import { sequelize } from "@/config/database";

export interface ISipDevice {
    id: number;
    uuid: string;
    company_uuid: string;
    user_uuid: string | null;
    site_uuid: string | null;
    mac_address: string;
    serial_number: string | null;
    supplied_by: string;
    vendor: string;
    model: string;
    label: string | null;
    sip_username: string | null;
    sip_password: string;
    prov_username: string;
    prov_password: string;
    status: string;
    last_seen_at: Date | null;
    last_user_agent: string | null;
    last_ip: string | null;
    provisioned_at: Date | null;
    rps_pushed_at: Date | null;
    rps_error: string | null;
    created_by: string | null;
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
}

export type SipDeviceCreation = Omit<ISipDevice, "id" | "uuid" | "created_at" | "updated_at" | "deleted_at" | "last_seen_at" | "last_user_agent" | "last_ip" | "provisioned_at" | "rps_pushed_at" | "rps_error"> &
    Partial<Pick<ISipDevice, "uuid" | "last_seen_at" | "last_user_agent" | "last_ip" | "provisioned_at" | "rps_pushed_at" | "rps_error">>;

class SipDevice extends Model<ISipDevice, SipDeviceCreation> implements ISipDevice {
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public user_uuid!: string | null;
    public site_uuid!: string | null;
    public mac_address!: string;
    public serial_number!: string | null;
    /** "customer" (they brought it) or "us" (we supplied it). */
    public supplied_by!: string;
    public vendor!: string;
    public model!: string;
    public label!: string | null;
    public sip_username!: string | null;
    public sip_password!: string;
    public prov_username!: string;
    public prov_password!: string;
    public status!: string;
    public last_seen_at!: Date | null;
    public last_user_agent!: string | null;
    public last_ip!: string | null;
    public provisioned_at!: Date | null;
    public rps_pushed_at!: Date | null;
    public rps_error!: string | null;
    public created_by!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
    public deleted_at!: Date | null;
}

SipDevice.init(
    {
        id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
        uuid: { type: DataTypes.STRING(36), allowNull: false, defaultValue: DataTypes.UUIDV4, unique: true },
        company_uuid: { type: DataTypes.STRING(36), allowNull: false },
        user_uuid: { type: DataTypes.STRING(36), allowNull: true },
        site_uuid: { type: DataTypes.STRING(36), allowNull: true },
        mac_address: { type: DataTypes.STRING(12), allowNull: false },
        serial_number: { type: DataTypes.STRING(64), allowNull: true },
        supplied_by: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "customer" },
        vendor: { type: DataTypes.STRING(20), allowNull: false },
        model: { type: DataTypes.STRING(40), allowNull: false },
        label: { type: DataTypes.STRING(100), allowNull: true },
        sip_username: { type: DataTypes.STRING(40), allowNull: true },
        sip_password: { type: DataTypes.STRING(64), allowNull: false },
        prov_username: { type: DataTypes.STRING(40), allowNull: false },
        prov_password: { type: DataTypes.STRING(64), allowNull: false },
        status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "pending" },
        last_seen_at: { type: DataTypes.DATE, allowNull: true },
        last_user_agent: { type: DataTypes.STRING(120), allowNull: true },
        last_ip: { type: DataTypes.STRING(45), allowNull: true },
        provisioned_at: { type: DataTypes.DATE, allowNull: true },
        rps_pushed_at: { type: DataTypes.DATE, allowNull: true },
        rps_error: { type: DataTypes.STRING(255), allowNull: true },
        created_by: { type: DataTypes.STRING(36), allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        deleted_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
        sequelize,
        tableName: "sip_devices",
        modelName: "SipDevice",
        timestamps: true,
        /* Removing a phone is a hard delete: mac_address is unique and the
           same handset must be addable again straight away. */
        paranoid: false,
        underscored: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        deletedAt: "deleted_at",
        defaultScope: { attributes: { exclude: ["sip_password", "prov_password"] } },
        scopes: { withSecrets: { attributes: { include: ["sip_password", "prov_password"] } } },
    },
);

export default SipDevice;
