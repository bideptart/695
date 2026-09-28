import { Optional } from "sequelize";

export interface IRole {
    id: number;
    uuid: string;
    company_uuid: string;
    name: string;
    permission: JSON;
    description: string;
    display: boolean;
    created_at: Date;
    updated_at: Date;
}

// Define the optional attributes for creating records
export interface IRoleCreationAttributes extends Optional<IRole, "id" | "uuid" | "created_at" | "updated_at"> { }