"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const IdentityProofModel_1 = __importDefault(require("./IdentityProofModel"));
// --------------------------------------------------------
// 3. Model Class
// --------------------------------------------------------
class IdentityAddress extends sequelize_1.Model {
    static associate(models) {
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
IdentityAddress.init({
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
        allowNull: false,
    },
    identity_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    address_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    address: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
    },
}, {
    sequelize: database_1.sequelize,
    modelName: "IdentityAddress",
    tableName: "identity_address",
    underscored: true,
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
IdentityAddress.hasMany(IdentityProofModel_1.default, {
    sourceKey: "address_id",
    foreignKey: "address_id",
    as: "address_proof",
});
exports.default = IdentityAddress;
