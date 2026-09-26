"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const IdentityProofModel_1 = __importDefault(require("./IdentityProofModel"));
const IdentityAddressModel_1 = __importDefault(require("./IdentityAddressModel"));
// --------------------------------------------------------
// 3. Model Class
// --------------------------------------------------------
class Identity extends sequelize_1.Model {
}
// --------------------------------------------------------
// 4. Initialize Model
// --------------------------------------------------------
Identity.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.UUID,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
        primaryKey: true
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true
    },
    identity_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true
    },
    identity_type: {
        type: sequelize_1.DataTypes.ENUM("Personal", "Business"),
        defaultValue: "Personal"
    },
    status_identity: {
        type: sequelize_1.DataTypes.ENUM("pending", "approved", "rejected"),
        defaultValue: "pending"
    },
    status_address: {
        type: sequelize_1.DataTypes.ENUM("pending", "approved", "rejected"),
        defaultValue: "pending"
    },
    identity: {
        type: sequelize_1.DataTypes.TEXT('long'),
        allowNull: true,
        get() {
            const rawValue = this.getDataValue('identity');
            try {
                return rawValue ? JSON.parse(rawValue) : null;
            }
            catch (_a) {
                return rawValue;
            }
        },
        set(value) {
            this.setDataValue('identity', JSON.stringify(value));
        }
    },
    address_id: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: true
    },
    address: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true
    }
}, {
    sequelize: database_1.sequelize,
    modelName: "Identity",
    tableName: "identities",
    underscored: true,
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at"
});
Identity.hasMany(IdentityProofModel_1.default, {
    sourceKey: "identity_id",
    foreignKey: "identity_id",
    as: "identity_proof",
    // constraints: false,
});
Identity.hasMany(IdentityProofModel_1.default, {
    sourceKey: "identity_id",
    foreignKey: "identity_id",
    as: "identity_supporting_document",
});
Identity.hasMany(IdentityAddressModel_1.default, {
    foreignKey: "identity_id",
    as: "address_proof",
});
exports.default = Identity;
