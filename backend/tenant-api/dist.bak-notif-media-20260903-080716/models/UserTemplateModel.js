"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserTemplate = void 0;
const sequelize_1 = require("sequelize");
class UserTemplateModel extends sequelize_1.Model {
}
// Function to initialize the model with a dynamic Sequelize instance
const UserTemplate = (sequelizeInstance) => {
    UserTemplateModel.init({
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
        name: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: false,
        },
        settings: {
            type: sequelize_1.DataTypes.JSON(),
            allowNull: false,
            get() {
                const value = this.getDataValue('settings');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                }
                catch (e) {
                    return value;
                }
            },
        },
        greetings: {
            type: sequelize_1.DataTypes.JSON(),
            allowNull: false,
            get() {
                const value = this.getDataValue('greetings');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                }
                catch (e) {
                    return value;
                }
            },
        },
        created_by: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: false,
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
        tableName: "user_template",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    });
    return UserTemplateModel;
};
exports.UserTemplate = UserTemplate;
exports.default = exports.UserTemplate;
//# sourceMappingURL=UserTemplateModel.js.map