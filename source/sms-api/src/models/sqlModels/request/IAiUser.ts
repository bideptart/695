import { Optional } from "sequelize";

export interface IAiUser {
    id: number;
    uuid: string;
    company_uuid?: string;
    ai_user_id?: string;
    api_key?: string;
    created_at?: Date;
    updated_at?: Date;
}

export interface AiUserAttributes extends Optional<IAiUser, "id" | "created_at" | "updated_at"> { }