import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "../config/database";
import { v4 as uuidv4 } from "uuid";
import PlanRequestAdminReply from "./PlanRequestAdminReply";

/* =======================
   Interfaces
======================= */

export interface IPlanRequest {
    id: number;
    uuid: string;
    website_uuid: string | null;
    full_name: string;
    email: string;
    contact: string;
    message: any;
    created_at: Date;
    updated_at: Date;
}

export type PlanRequestCreationAttributes =
    Optional<IPlanRequest, "id" | "uuid" | "website_uuid" | "created_at" | "updated_at">;

/* =======================
   Model
======================= */

class PlanRequest
    extends Model<IPlanRequest, PlanRequestCreationAttributes>
    implements IPlanRequest {
    public id!: number;
    public uuid!: string;
    public website_uuid!: string | null;
    public full_name!: string;
    public email!: string;
    public contact!: string;
    public message!: any;
    public created_at!: Date;
    public updated_at!: Date;
}

PlanRequest.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },

        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            defaultValue: uuidv4,
        },

        website_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },

        full_name: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },

        email: {
            type: DataTypes.STRING(255),
            allowNull: false,
        },

        contact: {
            type: DataTypes.STRING(15),
            allowNull: true,
        },

        message: {
            type: DataTypes.JSON,
            allowNull: false,
        },

        created_at: {
            type: DataTypes.DATE,
            defaultValue: DataTypes.NOW,
        },

        updated_at: {
            type: DataTypes.DATE,
            defaultValue: DataTypes.NOW,
        },
    },
    {
        sequelize,
        modelName: "PlanRequest",
        tableName: "plan_requests",
        timestamps: false,   // 👈 disables createdAt & updatedAt
        underscored: true,
    }
);

PlanRequest.sync(); // This creates the table if it doesn't exist (and does nothing if it already exists)

PlanRequest.hasMany(PlanRequestAdminReply, {
    foreignKey: "plan_request_uuid",
    sourceKey: "uuid",
    as: "admin_replies",
    constraints: false
});

export default PlanRequest;
