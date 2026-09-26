"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
// --------------------------------------------------------
// 3. Typed Model Class
// --------------------------------------------------------
class IdentityProof extends sequelize_1.Model {
    static associate(models) {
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
IdentityProof.init({
    uuid: {
        type: sequelize_1.DataTypes.UUID,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        defaultValue: null,
    },
    identity_id: {
        type: sequelize_1.DataTypes.STRING(36),
        defaultValue: null,
    },
    address_id: {
        type: sequelize_1.DataTypes.STRING(36),
        defaultValue: null,
    },
    proof_type_id: {
        type: sequelize_1.DataTypes.STRING(50),
        defaultValue: null,
    },
    proof_id: {
        type: sequelize_1.DataTypes.STRING(50),
        defaultValue: null,
    },
    encrypted_file_id: {
        type: sequelize_1.DataTypes.STRING(50),
        defaultValue: null,
    },
    type: {
        type: sequelize_1.DataTypes.ENUM("driving_licence", "national_id", "passport", "residence_permit", "visa", "business_registration", "trade_license", "commercial_register", "other"),
        defaultValue: null,
    },
    proof_name: {
        type: sequelize_1.DataTypes.STRING(255),
        defaultValue: null,
    },
    filename: {
        type: sequelize_1.DataTypes.STRING(50),
        defaultValue: null,
    },
    proof_of: {
        type: sequelize_1.DataTypes.ENUM("Identity", "Address"),
        defaultValue: "Identity",
    },
}, {
    sequelize: database_1.sequelize,
    modelName: "IdentityProof",
    tableName: "identity_proofs",
    timestamps: true,
    underscored: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = IdentityProof;
