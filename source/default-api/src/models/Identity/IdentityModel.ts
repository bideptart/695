"use strict";
import {
    Model,
    DataTypes,
    Optional
} from "sequelize";
import { sequelize } from "@/config/database";
import IdentityProof from "./IdentityProofModel";
import IdentityAddress from "./IdentityAddressModel";

// --------------------------------------------------------
// 1. Attributes Interface
// --------------------------------------------------------
export interface IdentityAttributes {
    id?: number;
    uuid?: string;
    user_uuid?: string | null;

    identity_id?: string | null;
    identity_type?: "Personal" | "Business";

    status_identity?: "pending" | "approved" | "rejected";
    status_address?: "pending" | "approved" | "rejected";

    address_id?: string | null;
    address?: object | null;

    identity?: string | null;

    created_at?: Date;
    updated_at?: Date;
}

// --------------------------------------------------------
// 2. Optional fields when creating
// --------------------------------------------------------
export interface IdentityCreationAttributes
    extends Optional<
        IdentityAttributes,
        | "id"
        | "uuid"
        | "user_uuid"
        | "identity_id"
        | "identity_type"
        | "status_identity"
        | "status_address"
        | "address_id"
        | "address"
        | "identity"
        | "created_at"
        | "updated_at"
    > { }

// --------------------------------------------------------
// 3. Model Class
// --------------------------------------------------------
class Identity
    extends Model<IdentityAttributes, IdentityCreationAttributes>
    implements IdentityAttributes {

    id!: number;
    uuid!: string;
    user_uuid!: string | null;

    identity_id!: string | null;
    identity_type!: "Personal" | "Business";

    status_identity!: "pending" | "approved" | "rejected";
    status_address!: "pending" | "approved" | "rejected";

    address_id!: string | null;
    address!: object | null;

    identity!: string | null;

    readonly created_at!: Date;
    readonly updated_at!: Date;
}

// --------------------------------------------------------
// 4. Initialize Model
// --------------------------------------------------------
Identity.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            primaryKey: true
        },

        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true
        },

        identity_id: {
            type: DataTypes.STRING(36),
            allowNull: true
        },

        identity_type: {
            type: DataTypes.ENUM("Personal", "Business"),
            defaultValue: "Personal"
        },

        status_identity: {
            type: DataTypes.ENUM("pending", "approved", "rejected"),
            defaultValue: "pending"
        },

        status_address: {
            type: DataTypes.ENUM("pending", "approved", "rejected"),
            defaultValue: "pending"
        },

        identity: {
            type: DataTypes.TEXT('long'),
            allowNull: true,
            get() {
                const rawValue = this.getDataValue('identity');
                try {
                    return rawValue ? JSON.parse(rawValue) : null;
                } catch {
                    return rawValue;
                }
            },
            set(value) {
                this.setDataValue('identity', JSON.stringify(value));
            }
        },

        address_id: {
            type: DataTypes.STRING(50),
            allowNull: true
        },

        address: {
            type: DataTypes.JSON,
            allowNull: true
        }
    },
    {
        sequelize,
        modelName: "Identity",
        tableName: "identities",
        underscored: true,
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at"
    }
);


Identity.hasMany(IdentityProof, {
    sourceKey: "identity_id",
    foreignKey: "identity_id",
    as: "identity_proof",
    // constraints: false,
});
Identity.hasMany(IdentityProof, {
    sourceKey: "identity_id",
    foreignKey: "identity_id",
    as: "identity_supporting_document",
});
Identity.hasMany(IdentityAddress, {
    foreignKey: "identity_id",
    as: "address_proof",
});
export default Identity;
