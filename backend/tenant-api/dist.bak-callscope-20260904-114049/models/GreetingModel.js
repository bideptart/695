"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initGreetingModel = void 0;
const sequelize_1 = require("sequelize");
class Greeting extends sequelize_1.Model {
}
// Function to initialize the model with a dynamic Sequelize instance
const initGreetingModel = (sequelizeInstance) => {
    Greeting.init({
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
        user_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        name: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        filename: {
            type: sequelize_1.DataTypes.STRING(30),
            allowNull: true,
        },
        duration: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: true,
        },
        size: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: true,
        },
        type: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        is_default: {
            type: sequelize_1.DataTypes.BOOLEAN,
            defaultValue: true,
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
        tableName: "ivrfiles",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    });
    return Greeting;
};
exports.initGreetingModel = initGreetingModel;
exports.default = Greeting;
//# sourceMappingURL=GreetingModel.js.map