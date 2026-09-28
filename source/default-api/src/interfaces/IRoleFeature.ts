import { Optional } from "sequelize";

export interface IRoleFeature {
    id: number;
    uuid: string;
    plan_uuid: string;
    role_uuid: string;
    permission: JSON;
    description: string;
    created_at: Date;
    updated_at: Date;
}

export interface RoleFeatureCreationAttributes extends Optional<IRoleFeature, "id" | "uuid" | "created_at" | "updated_at"> { }
