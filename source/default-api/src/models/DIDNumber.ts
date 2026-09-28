import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IDid, IDidCreationAttributes } from "../interfaces/IDID";
import { v4 } from "uuid";
import User from "./User";
import Site from "./Site";
import Company from "./Company";
import { json } from "sequelize";
import { hasHtmlMarkup } from "@/utils/inputSecurity";
import { ownerForUpdate, ownerFromRouting } from "@/lib/numberOwner";

class DIDNumber extends Model<IDid, IDidCreationAttributes> implements IDid {
    public id!: number;
    public uuid!: string | null;
    public company_uuid!: string | null;
    public site_uuid!: string | null;
    public user_uuid!: string | null;
    public created_by!: string;
    public did_number!: string | null;
    public did_country!: string | null;
    public did_city!: string | null;
    public did_state!: string | null;
    public did_name!: string | null;
    public buy_date!: Date | null | string;
    public renewal_date!: Date | null | string;
    public monthly_cost!: number;
    public setup_cost!: number;
    public type!: "F" | "P" | "A" | string;
    public did_type!: "N" | "L" | "T" | "M" | string;
    public is_fax_enabled!: boolean;
    public forward_call_actions!: string | null;
    public outgoing_call_recording!: string | null;
    public settings!: string | null;
    public did_order_id!: string | null;
    public did_id!: string | null;
    public package_uuid!: string | null;
    public identity_id!: string | null;
    public identity_address_id!: string | null;
    public features!: JSON | null;
    public verification_status!: string | null;
    public did_status_response!: JSON | null;
    public status!: "A" | "D";
    /** Derived from the routing blob by the hooks below (audit row 1.11). */
    public owner_type!: string | null;
    public owner_uuid!: string | null;
    public created_at!: Date;
    public updated_at!: Date;
    public deleted_at!: Date | null;
}

DIDNumber.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            unique: true,
            allowNull: true,
            primaryKey: true,
            defaultValue: v4,
        },
        company_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },
        site_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        did_order_id: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        did_id: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        package_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        identity_id: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        identity_address_id: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        created_by: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },
        did_number: {
            type: DataTypes.STRING(15),
            allowNull: false,
        },
        did_country: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        did_city: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        did_state: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        did_name: {
            type: DataTypes.STRING(30),
            allowNull: true,
            validate: {
                noHtmlMarkup(value: string | null) {
                    if (hasHtmlMarkup(value)) {
                        throw new Error("DID name cannot contain HTML markup.");
                    }
                },
            },
        },
        buy_date: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        renewal_date: {
            type: DataTypes.DATEONLY,
            allowNull: true,
        },
        monthly_cost: {
            type: DataTypes.DECIMAL(10, 3),
            allowNull: false,
            defaultValue: 0.0,
        },
        setup_cost: {
            type: DataTypes.DECIMAL(10, 3),
            allowNull: false,
            defaultValue: 0.0,
        },
        type: {
            type: DataTypes.ENUM("F", "P", "A"),
            allowNull: false,
            defaultValue: "F",
            comment: "F=>FREE, P=>PAID, A=>ASSIGNED",
        },
        did_type: {
            type: DataTypes.ENUM("N", "L", "T", "M"),
            allowNull: false,
            defaultValue: "L",
            comment: "N=>NATIONAL, L=>LOCAL, T=>TOLLFREE, M=>MOBILE",
        },
        is_fax_enabled: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        forward_call_actions: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        outgoing_call_recording: {
            type: DataTypes.TEXT,
            allowNull: true
        },
        settings: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        features: {
            type: DataTypes.JSON,
            allowNull: true,
        },
        verification_status: {
            type: DataTypes.ENUM,
            values: ["awaiting", "pending", "rejected", "approved"],
            defaultValue: "awaiting",
        },
        status: {
            type: DataTypes.ENUM,
            values: ["A", "D"],
            defaultValue: "A",
        },
        did_status_response: {
            type: DataTypes.JSON,
            allowNull: true,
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
        /* Who the number belongs to, as columns (audit row 1.11). Written by the
           hooks from forward_call_actions / user_uuid on every save. */
        owner_type: {
            type: DataTypes.STRING(16),
            allowNull: true,
        },
        owner_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
    },
    {
        sequelize,
        modelName: "DIDNumber",
        tableName: "did_numbers",
        timestamps: true,
        paranoid: true,
        underscored: true,
    }
);

/* The owner columns arrived after the table (14 Sep 2026). Added on first use
   when missing, like sip_devices.supplied_by, so a box that never runs
   migrations still works. */
let ownerColumnsReady: Promise<void> | null = null;
export const ensureOwnerColumns = (): Promise<void> => {
    if (!ownerColumnsReady) {
        ownerColumnsReady = (async () => {
            const [rows]: any = await sequelize.query(
                "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'did_numbers' AND COLUMN_NAME = 'owner_type'",
            );
            const first = Array.isArray(rows) ? rows[0] : rows;
            if (Number(first && first.n) > 0) return;
            await sequelize.query("ALTER TABLE `did_numbers` ADD COLUMN `owner_type` VARCHAR(16) NULL, ADD COLUMN `owner_uuid` VARCHAR(36) NULL");
        })().catch((error) => {
            ownerColumnsReady = null;
            throw error;
        });
    }
    return ownerColumnsReady;
};

/* Every write path keeps the columns in step with the routing blob. A bulk
   update sees only the values it carries (see ownerForUpdate); an instance
   save sees the whole row. */
DIDNumber.addHook("beforeBulkUpdate", async (options: any) => {
    const owner = ownerForUpdate(options.attributes || {});
    if (!owner) return;
    await ensureOwnerColumns();
    options.attributes = { ...(options.attributes || {}), ...owner };
    if (Array.isArray(options.fields)) {
        for (const f of ["owner_type", "owner_uuid"]) if (!options.fields.includes(f)) options.fields.push(f);
    }
});
DIDNumber.addHook("beforeSave", async (instance: any) => {
    await ensureOwnerColumns();
    const owner = ownerFromRouting(instance.forward_call_actions, instance.user_uuid);
    instance.owner_type = owner.owner_type;
    instance.owner_uuid = owner.owner_uuid;
});
DIDNumber.addHook("beforeBulkCreate", async (instances: any[]) => {
    await ensureOwnerColumns();
    for (const instance of instances) {
        const owner = ownerFromRouting(instance.forward_call_actions, instance.user_uuid);
        instance.owner_type = owner.owner_type;
        instance.owner_uuid = owner.owner_uuid;
    }
});

export default DIDNumber;
