"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initIvrModel = void 0;
const sequelize_1 = require("sequelize");
class Ivr extends sequelize_1.Model {
}
// Function to initialize the model with a dynamic Sequelize instance
const initIvrModel = (sequelizeInstance) => {
    Ivr.init({
        id: {
            type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            defaultValue: sequelize_1.DataTypes.UUIDV4,
            allowNull: false,
            unique: true,
        },
        created_by: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        name: {
            type: sequelize_1.DataTypes.STRING(30),
            allowNull: true,
        },
        greetings: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        settings: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        greeting_short: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        invalid_sound: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        no_input_sound: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        max_failures: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: true,
        },
        max_timeouts: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: true,
        },
        timeout_limit: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: true,
        },
        exec_on_max_failures: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        exec_on_max_timeouts: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        ivr_option: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
        },
        generic_keys: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        language: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        site: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        did_number: {
            type: sequelize_1.DataTypes.STRING(15),
            allowNull: true,
        },
        extension: {
            type: sequelize_1.DataTypes.STRING(6),
            allowNull: true,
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
        },
    }, {
        sequelize: sequelizeInstance,
        tableName: "ivrs",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    });
    return Ivr;
};
exports.initIvrModel = initIvrModel;
exports.default = Ivr;
//# sourceMappingURL=IvrModel.js.map