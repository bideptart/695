import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IRole, IRoleCreationAttributes } from "../interfaces/IRole";
import { v4 } from "uuid";
import RoleFeature from "./RoleFeature";

class Role extends Model<IRole, IRoleCreationAttributes> implements IRole {
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public name!: string;
    public permission!: JSON;
    public description!: string;
    public display!: boolean;
    public created_at!: Date;
    public updated_at!: Date;
    public deleted_at!: Date | null;
}

// Initialize the model
Role.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: false,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            defaultValue: v4,
            primaryKey: true,
            unique: true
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
        display: {
            type: DataTypes.BOOLEAN,
            defaultValue: true,
            allowNull: true,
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
        tableName: "roles",
        modelName: "Role",
        timestamps: true,
        underscored: true,
    }
);

Role.hasOne(RoleFeature, { foreignKey: "role_uuid", as: "plan_role_feature", constraints: false });
RoleFeature.belongsTo(Role, { foreignKey: "role_uuid", targetKey: "uuid", as: "role", constraints: false });

export default Role;
