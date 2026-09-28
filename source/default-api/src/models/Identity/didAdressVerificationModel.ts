"use strict";
import {
    Model,
    DataTypes,
    Optional
} from "sequelize";
import { sequelize } from "@/config/database";

// --------------------------------------------------------
// 1. Attributes Interface
// --------------------------------------------------------
export interface DidAddressVerificationAttributes {
    id?: number;
    uuid?: string;
    created_at?: Date;
    updated_at?: Date;

    user_uuid?: string | null;
    did_id?: string | null;
    did_number?: string | null;
    identity_id?: string | null;
    identity_address_id?: string | null;

    address_verification_id?: string | null;

    address_verification_data?: any | null;
}

// Optional fields while creating
export interface DidAddressVerificationCreationAttributes
    extends Optional<
        DidAddressVerificationAttributes,
        "id" | "created_at" | "updated_at"
    > { }

// --------------------------------------------------------
// 2. Model Class
// --------------------------------------------------------
class DidAddressVerification
    extends Model<
        DidAddressVerificationAttributes,
        DidAddressVerificationCreationAttributes
    >
    implements DidAddressVerificationAttributes {
    public id!: number;
    public uuid!: string;

    public user_uuid!: string | null;
    public did_id!: string | null;
    public did_number!: string | null;
    public identity_id!: string | null;
    public identity_address_id!: string | null;

    public address_verification_id!: string | null;
    public provider!: string | null;

    public address_verification_data!: any | null;

    public readonly created_at!: Date;
    public readonly updated_at!: Date;

    static associate(models: any) {
        // Example (optional):
        // DidAddressVerification.belongsTo(models.Identity, {
        //     foreignKey: "identity_id",
        //     as: "identity"
        // });
    }
}

// --------------------------------------------------------
// 3. Initialize Model
// --------------------------------------------------------
DidAddressVerification.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true
        },

        uuid: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            allowNull: false,
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true
        },

        did_id: {
            type: DataTypes.INTEGER,
            allowNull: true
        },
        did_number: {
            type: DataTypes.STRING(15),
            allowNull: true
        },

        identity_id: {
            type: DataTypes.STRING(36),
            allowNull: true
        },

        identity_address_id: {
            type: DataTypes.STRING(36),
            allowNull: true
        },

        address_verification_id: {
            type: DataTypes.STRING(100),
            allowNull: true
        },

        address_verification_data: {
            type: DataTypes.JSON,
            allowNull: true
        },

    },
    {
        sequelize,
        modelName: "DidAddressVerification",
        tableName: "did_address_verifications",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        underscored: true
    }
);

export default DidAddressVerification;
