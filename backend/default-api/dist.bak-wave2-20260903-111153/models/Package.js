"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
// -----------------------------------------------
// 3. Model Class
// -----------------------------------------------
class Package extends sequelize_1.Model {
}
// -----------------------------------------------
// 4. Initialize Model
// -----------------------------------------------
Package.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.UUID,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
    },
    did_country: {
        type: sequelize_1.DataTypes.JSON, // stores your array of country objects
        allowNull: true,
    },
    packages_type: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    // cost: {
    //     type: DataTypes.JSON,   // stores your array of package cost objects
    //     allowNull: true,
    // },
    cost: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
        get() {
            const rawValue = this.getDataValue("cost");
            try {
                return rawValue ? JSON.parse(rawValue) : [];
            }
            catch (e) {
                console.error("Invalid JSON in cost:", rawValue);
                return [];
            }
        },
        set(value) {
            // Save always as JSON string
            this.setDataValue("cost", JSON.stringify(value));
        }
    },
    status: {
        type: sequelize_1.DataTypes.INTEGER, // since your table stores '1'
        defaultValue: 1,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    updated_at: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
}, {
    sequelize: database_1.sequelize,
    modelName: "Package",
    tableName: "packages",
    underscored: true,
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = Package;
