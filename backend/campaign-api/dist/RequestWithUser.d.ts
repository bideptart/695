export interface IUser {
    user_uuid: string;
    company_uuid: string;
    role: string | null;
    username: string | null;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    extension: string;
    domain?: string;
    db_name?: string;
    connectionTenant: string;
}
