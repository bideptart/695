"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Contact = void 0;
const sequelize_1 = require("sequelize");
class ContactModel extends sequelize_1.Model {
}
// Function to initialize the model with a dynamic Sequelize instance
const Contact = (sequelizeInstance) => {
    ContactModel.init({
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
            allowNull: false,
        },
        name: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: false,
        },
        email: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        phone: {
            type: sequelize_1.DataTypes.STRING(15),
            allowNull: false,
        },
        address: {
            type: sequelize_1.DataTypes.STRING(255),
            allowNull: true,
        },
        country: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        state: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        city: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: true,
        },
        zip: {
            type: sequelize_1.DataTypes.STRING(10),
            allowNull: true,
        },
        profile: {
            type: sequelize_1.DataTypes.STRING(150),
            allowNull: true,
        },
        favourite: {
            type: sequelize_1.DataTypes.TINYINT,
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
        },
    }, {
        sequelize: sequelizeInstance,
        tableName: "contacts",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    });
    return ContactModel;
};
exports.Contact = Contact;
exports.default = exports.Contact;
//# sourceMappingURL=ContactModel.js.map