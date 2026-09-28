import { Optional } from "sequelize";

export interface IVerificationTokenAttributes {
    id: number;
    email: string | null;
    token: string | null;
    created_at: Date;
    updated_at: Date;
}

export interface VerificationTokenAttributes extends Optional<IVerificationTokenAttributes, "id" | "email" | "token" | "created_at" | "updated_at"> { }