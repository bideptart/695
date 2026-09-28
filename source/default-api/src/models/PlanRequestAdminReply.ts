import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/database";
import { v4 as uuidv4 } from "uuid";

class PlanRequestAdminReply extends Model {
    public id!: number;
    public uuid!: string;
    public plan_request_uuid!: string;
    public reply!: string;

    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

PlanRequestAdminReply.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
        },

        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            defaultValue: uuidv4,
        },

        plan_request_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },

        reply: {
            type: DataTypes.TEXT("long"),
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
        },
    },
    {
        sequelize,
        tableName: "plan_requests_admin_replies",
        modelName: "PlanRequestAdminReply",
        timestamps: false,   // 👈 disables createdAt & updatedAt
        underscored: true,
    }
);
PlanRequestAdminReply.sync(); // This creates the table if it doesn't exist (and does nothing if it already exists)

export default PlanRequestAdminReply;
