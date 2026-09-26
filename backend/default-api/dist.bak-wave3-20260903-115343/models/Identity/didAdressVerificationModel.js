"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
// --------------------------------------------------------
// 2. Model Class
// --------------------------------------------------------
class DidAddressVerification extends sequelize_1.Model {
    static associate(models) {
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
DidAddressVerification.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true
    },
    uuid: {
        type: sequelize_1.DataTypes.UUID,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
        allowNull: false,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true
    },
    did_id: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true
    },
    did_number: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: true
    },
    identity_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true
    },
    identity_address_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true
    },
    address_verification_id: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true
    },
    address_verification_data: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true
    },
}, {
    sequelize: database_1.sequelize,
    modelName: "DidAddressVerification",
    tableName: "did_address_verifications",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    underscored: true
});
exports.default = DidAddressVerification;
