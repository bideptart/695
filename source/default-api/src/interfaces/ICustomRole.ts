import { Optional } from "sequelize";

export interface ICustomRole {
    id: number;
    uuid: string;
    role_uuid: string;
    company_uuid: string;
    name: string;
    permission: JSON;
    description: string;
    created_at: Date;
    updated_at: Date;
}

// Define the optional attributes for creating records
export interface CustomRoleCreationAttributes extends Optional<ICustomRole, "id" | "uuid" | "created_at" | "updated_at"> { }