import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { v4 } from "uuid";
import { IRoleFeature, RoleFeatureCreationAttributes } from "@/interfaces/IRoleFeature";
import Role from "./Role";
import Plan from "./Plan";

class RoleFeature extends Model<IRoleFeature, RoleFeatureCreationAttributes> implements IRoleFeature {
    public id!: number;
    public uuid!: string;
    public plan_uuid!: string;
    public role_uuid!: string;
    public permission!: JSON;
    public description!: string;
    public created_at!: Date;
    public updated_at!: Date;
}

RoleFeature.init(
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
        plan_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false
        },
        role_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false
        },
        permission: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue("permission");
                try {
                    return value && typeof value === "string" ? JSON.parse(value) : value;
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
        tableName: "role_features",
        modelName: "RoleFeature",
        timestamps: true,
        underscored: true,
        indexes: [
            {
                unique: true,
                fields: ["plan_uuid", "role_uuid"],
                name: "unique_plan_role",
            },
        ],
    }
);

export default RoleFeature;
