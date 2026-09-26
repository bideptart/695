"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.defineTimezoneModel = exports.Timezone = void 0;
const sequelize_1 = require("sequelize");
// Extend the Sequelize Model with TypeScript typing
class Timezone extends sequelize_1.Model {
}
exports.Timezone = Timezone;
// Define the model
const defineTimezoneModel = (sequelize) => {
    Timezone.init({
        country_code: {
            type: sequelize_1.DataTypes.STRING(2), // ISO 3166-1 alpha-2 country code
            allowNull: false,
            primaryKey: true, // Assuming country_code is unique
        },
        timezone: {
            type: sequelize_1.DataTypes.STRING,
            allowNull: false,
        },
        gmt_offset: {
            type: sequelize_1.DataTypes.FLOAT,
            allowNull: false,
        },
        dst_offset: {
            type: sequelize_1.DataTypes.FLOAT,
            allowNull: false,
        },
        raw_offset: {
            type: sequelize_1.DataTypes.FLOAT,
            allowNull: false,
        },
    }, {
        sequelize,
        modelName: 'Timezone',
        tableName: 'timezones', // Replace with the actual table name
        timestamps: false, // No createdAt or updatedAt columns
    });
    return Timezone;
};
exports.defineTimezoneModel = defineTimezoneModel;
