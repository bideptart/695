import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IDid, IDidCreationAttributes } from "../interfaces/IDID";
import { v4 } from "uuid";
import User from "./User";
import Site from "./Site";
import Company from "./Company";

class DeletedDIDNumber extends Model<IDid, IDidCreationAttributes> implements IDid {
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
    public created_at!: Date;
    public updated_at!: Date;
    public deleted_at!: Date | null;
}

DeletedDIDNumber.init(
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
    },
    {
        sequelize,
        modelName: "DeletedDIDNumber",
        tableName: "deleted_did_numbers",
        timestamps: true,
        underscored: true
    }
);

DeletedDIDNumber.belongsTo(Site, {
    foreignKey: "site_uuid",
    targetKey: "uuid",
    as: "site_data",
});

DeletedDIDNumber.belongsTo(Company, {
    foreignKey: "company_uuid",
    targetKey: "uuid",
    as: "company_details",
});

DeletedDIDNumber.belongsTo(User, {
    foreignKey: "user_uuid",
    targetKey: "uuid",
    as: "user_details",
});

export default DeletedDIDNumber;
