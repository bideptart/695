"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class DIDPackageCost extends sequelize_1.Model {
}
DIDPackageCost.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        unique: true,
        allowNull: true,
        defaultValue: uuid_1.v4,
    },
    did_country: {
        type: sequelize_1.DataTypes.JSON(),
        allowNull: false,
        get() {
            const value = this.getDataValue('did_country');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
    },
    packages_type: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: true,
    },
    // cost: {
    //     type: DataTypes.TEXT,
    //     allowNull: true,
    //     get() {
    //         const value = this.getDataValue('cost');
    //         try {
    //             return value && typeof value === 'string' ? JSON.parse(value) : value;
    //         } catch (e) {
    //             return value;
    //         }
    //     },
    //     set(value: any) {
    //         this.setDataValue('cost', JSON.stringify(value));
    //     },
    // },
    cost: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        get() {
            const value = this.getDataValue('cost');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
    },
    status: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    updated_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    }
}, {
    sequelize: database_1.sequelize,
    modelName: "DIDPackageCost",
    tableName: "did_packages_cost",
    timestamps: true,
    paranoid: false, // explicitly disable soft delete
    underscored: true
});
exports.default = DIDPackageCost;
