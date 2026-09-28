import { Optional } from "sequelize";

export interface IPasswordResetRequestLogAttributes {
    id: number;
    user_uuid: string;
    email: string;
    type: string;
    created_at: Date;
    updated_at: Date;
}

export interface PasswordResetRequestLogAttributes
    extends Optional<
        IPasswordResetRequestLogAttributes,
        "id" | "created_at" | "updated_at"
    > { }
