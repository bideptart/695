"use strict";

import {
    Model,
    DataTypes,
    Optional
} from "sequelize";
import { sequelize } from "@/config/database";

// --------------------------------------------------------
// 1. Define Model Attributes (all DB columns)
// --------------------------------------------------------
export interface IdentityProofAttributes {
    uuid?: string;
    user_uuid?: string | null;
    identity_id?: string | null;
    address_id?: string | null;

    proof_type_id?: string | null;
    proof_id?: string | null;
    encrypted_file_id?: string | null;

    type?:
    | "driving_licence"
    | "national_id"
    | "passport"
    | "residence_permit"
    | "visa"
    | "business_registration"
    | "trade_license"
    | "commercial_register"
    | "other"
    | null;

    proof_name?: string | null;
    filename?: string | null;

    proof_of?: "Identity" | "Address";

    created_at?: Date;
    updated_at?: Date;
}

// --------------------------------------------------------
// 2. Creation attributes (what can be omitted on create)
// --------------------------------------------------------
export interface IdentityProofCreationAttributes
    extends Optional<
        IdentityProofAttributes,
        | "uuid"
        | "proof_name"
        | "filename"
        | "encrypted_file_id"
        | "proof_id"
        | "type"
        | "proof_of"
        | "created_at"
        | "updated_at"
    > { }

// --------------------------------------------------------
// 3. Typed Model Class
// --------------------------------------------------------
class IdentityProof
    extends Model<IdentityProofAttributes, IdentityProofCreationAttributes>
    implements IdentityProofAttributes {

    uuid!: string;
    user_uuid!: string | null;
    identity_id!: string | null;
    address_id!: string | null;

    proof_type_id!: string | null;
    proof_id!: string | null;
    encrypted_file_id!: string | null;

    type!: IdentityProofAttributes["type"];
    proof_name!: string | null;
    filename!: string | null;

    proof_of!: "Identity" | "Address";

    readonly created_at!: Date;
    readonly updated_at!: Date;

    static associate(models: any) {

        // ✅ Proof belongs to Identity
        IdentityProof.belongsTo(models.Identity, {
            foreignKey: "identity_id",
            as: "proof_identity",
        });

        // ✅ Proof has many Documents
        IdentityProof.hasMany(models.IdentityProofDocument, {
            foreignKey: "address_id",
            as: "address_proof",
        });
    }

    static globalSearchColumn() {
        return ["country", "city", "state", "zipcode", "address", "description"];
    }
}

// --------------------------------------------------------
// 4. Sequelize Model Init (full schema)
// --------------------------------------------------------
IdentityProof.init(
    {
        uuid: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
        },

        user_uuid: {
            type: DataTypes.STRING(36),
            defaultValue: null,
        },

        identity_id: {
            type: DataTypes.STRING(36),
            defaultValue: null,
        },
        address_id: {
            type: DataTypes.STRING(36),
            defaultValue: null,
        },

        proof_type_id: {
            type: DataTypes.STRING(50),
            defaultValue: null,
        },

        proof_id: {
            type: DataTypes.STRING(50),
            defaultValue: null,
        },

        encrypted_file_id: {
            type: DataTypes.STRING(50),
            defaultValue: null,
        },

        type: {
            type: DataTypes.ENUM(
                "driving_licence",
                "national_id",
                "passport",
                "residence_permit",
                "visa",
                "business_registration",
                "trade_license",
                "commercial_register",
                "other"
            ),
            defaultValue: null,
        },

        proof_name: {
            type: DataTypes.STRING(255),
            defaultValue: null,
        },

        filename: {
            type: DataTypes.STRING(50),
            defaultValue: null,
        },

        proof_of: {
            type: DataTypes.ENUM("Identity", "Address"),
            defaultValue: "Identity",
        },
    },
    {
        sequelize,
        modelName: "IdentityProof",
        tableName: "identity_proofs",
        timestamps: true,
        underscored: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    }
);

export default IdentityProof;
