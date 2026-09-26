"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Department = void 0;
const sequelize_1 = require("sequelize");
class DepartmentModel extends sequelize_1.Model {
}
// Function to initialize the model with a dynamic Sequelize instance
const Department = (sequelizeInstance) => {
    DepartmentModel.init({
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
        site: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
            defaultValue: null
        },
        name: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: false,
        },
        manager: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('manager');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                }
                catch (e) {
                    return value;
                }
            },
            set(value) {
                // Always ensure JSON, not stringified JSON
                if (typeof value === 'string') {
                    try {
                        this.setDataValue('manager', JSON.parse(value));
                    }
                    catch (_a) {
                        this.setDataValue('manager', value);
                    }
                }
                else {
                    this.setDataValue('manager', value);
                }
            }
        },
        members: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('members');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                }
                catch (e) {
                    return value;
                }
            },
            set(value) {
                // Always ensure JSON, not stringified JSON
                if (typeof value === 'string') {
                    try {
                        this.setDataValue('members', JSON.parse(value));
                    }
                    catch (_a) {
                        this.setDataValue('members', value);
                    }
                }
                else {
                    this.setDataValue('members', value);
                }
            }
        },
        description: {
            type: sequelize_1.DataTypes.TEXT(),
            allowNull: false,
        },
        extension: {
            type: sequelize_1.DataTypes.STRING(6),
            allowNull: true,
            defaultValue: null
        },
        caller_id: {
            type: sequelize_1.DataTypes.TEXT(),
            allowNull: true,
        },
        forward_call_actions: {
            type: sequelize_1.DataTypes.JSON(),
            allowNull: false,
            get() {
                const value = this.getDataValue('forward_call_actions');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                }
                catch (e) {
                    return value;
                }
            },
        },
        missed_call_sms_settings: {
            type: sequelize_1.DataTypes.TEXT(),
            allowNull: true,
            defaultValue: null
        },
        created_by: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: false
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
        tableName: "ring_groups",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    });
    return DepartmentModel;
};
exports.Department = Department;
exports.default = exports.Department;
//# sourceMappingURL=DepartmentModel.js.map