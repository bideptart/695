import { Request } from "express";

export interface IAuth {
    uuid: string;
    company_uuid: string;
    site_uuid: string;
    /* Which role the caller holds. AuthMiddleware builds req.auth by spreading
       the whole user row, so both of these have always been present at runtime
       - they were simply never declared here, which is why an authorisation
       check could not be written against them without the compiler objecting.
       Optional because a user may hold one, the other, or neither. */
    role_uuid?: string | null;
    custom_role_uuid?: string | null;
    first_name: string;
    last_name: string;
    role: string;
    status: string;
    email: string;
    password: string;
    extension: number|string;
    caller_id: string;
    db_name: string;
    website_uuid?: string | null;
    stripe_token: string;
    plan_duration: number;
    licenses: number;
    amount: number;
    permission: Object;
    plan_uuid: string;
    domain: string;
    token: string;
    current_device_uuid?: string;
    access_scope?: string;
    org_id?: string;
}
export interface IRequest extends Request {
    auth?: IAuth;
}

export interface IRequestAdmin extends Request {
    auth?: {
        uuid: string;
        org_id?: string;
    };
}
