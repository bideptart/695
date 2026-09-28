import { sequelize } from "@/config/database_sql";
import { Model, DataTypes } from "sequelize";
import { v4 } from "uuid";
import { AiUserAttributes, IAiUser } from "./request/IAiUser";

class AIUser extends Model<IAiUser, AiUserAttributes> implements IAiUser {
    public id!: number;
    public uuid!: string | null;
    public company_uuid!: string | null;
    public ai_user_id!: string | null;
    public api_key!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Initialize the model
AIUser.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: false,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            primaryKey: true,
            defaultValue: v4,
        },
        company_uuid: {
            type: DataTypes.STRING(16),
            allowNull: true,
        },
        ai_user_id: {
            type: DataTypes.STRING(16),
            allowNull: true,
        },
        api_key: {
            type: DataTypes.STRING(16),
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
        },
    },
    {
        sequelize,
        tableName: "ai_users",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    }
);


export default AIUser;