"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class Country extends sequelize_1.Model {
}
// Initialize the model
Country.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
    },
    countrycode: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: false
    },
    alpha2code: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: false,
    },
    countryprefix: {
        type: sequelize_1.DataTypes.STRING(6),
        allowNull: false,
    },
    currency: {
        type: sequelize_1.DataTypes.STRING(5),
        allowNull: false,
    },
    countryname: {
        type: sequelize_1.DataTypes.STRING(5),
        allowNull: false,
    },
}, {
    sequelize: database_1.sequelize,
    tableName: "countries",
    modelName: "Country",
    timestamps: false,
    underscored: true,
});
exports.default = Country;
