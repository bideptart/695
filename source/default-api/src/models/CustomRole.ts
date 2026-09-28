import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { v4 } from "uuid";
import { CustomRoleCreationAttributes, ICustomRole } from "@/interfaces/ICustomRole";

class CustomRole extends Model<ICustomRole, CustomRoleCreationAttributes> implements ICustomRole {
    public id!: number;
    public uuid!: string;
    public role_uuid!: string;
    public company_uuid!: string;
    public name!: string;
    public permission!: JSON;
    public description!: string;
    public created_at!: Date;
    public updated_at!: Date;
}

// Initialize the model
CustomRole.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            defaultValue: v4,
            primaryKey: true,
            unique: true
        },
        role_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false
        },
        company_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false
        },
        name: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        permission: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('permission');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        description: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        updated_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        }
    },
    {
        sequelize,
        tableName: "custom_roles",
        modelName: "CustomRole",
        underscored: true,
    }
);

export default CustomRole;