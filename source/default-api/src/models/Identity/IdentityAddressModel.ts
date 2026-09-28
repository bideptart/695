"use strict";
import {
    Model,
    DataTypes,
    Optional
} from "sequelize";
import { sequelize } from "@/config/database";
import IdentityProof from "./IdentityProofModel";

// --------------------------------------------------------
// 1. Attributes Interface
// --------------------------------------------------------
export interface IdentityAddressAttributes {
    id?: number;
    uuid?: string;
    user_uuid?: string;
    identity_id?: string;
    address_id?: string;
    address?: object | null;

    created_at?: Date;
    updated_at?: Date;
}

// --------------------------------------------------------
// 2. Optional fields when creating
// --------------------------------------------------------
export interface IdentityAddressCreationAttributes
    extends Optional<
        IdentityAddressAttributes,
        "id" | "created_at" | "updated_at"
    > { }

// --------------------------------------------------------
// 3. Model Class
// --------------------------------------------------------
class IdentityAddress
    extends Model<IdentityAddressAttributes, IdentityAddressCreationAttributes>
    implements IdentityAddressAttributes {

    id!: number;
    uuid!: string;
    user_uuid!: string;
    identity_id!: string;
    address_id!: string;
    address!: object | null;

    readonly created_at!: Date;
    readonly updated_at!: Date;

    static associate(models: any) {
        // One Identity -> Many IdentityAddress
        IdentityAddress.belongsTo(models.Identity, {
            foreignKey: "identity_id",
            targetKey: "uuid",
            as: "identity",
        });
    }
}

// --------------------------------------------------------
// 4. Initialize Model
// --------------------------------------------------------
IdentityAddress.init(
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
            allowNull: false,
        },

        identity_id: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },

        address_id: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },

        address: {
            type: DataTypes.JSON,
            allowNull: false,
        },

    },
    {
        sequelize,
        modelName: "IdentityAddress",
        tableName: "identity_address",
        underscored: true,
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    }
);
IdentityAddress.hasMany(IdentityProof, {
    sourceKey: "address_id",
    foreignKey: "address_id",
    as: "address_proof",
});

export default IdentityAddress;
