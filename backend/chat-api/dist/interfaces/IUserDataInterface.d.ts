export interface IUserDataInterface {
    uuid: string;
    company_uuid: string;
    site_uuid: string;
    first_name: string;
    last_name: string;
    role: string;
    status: string;
    email: string;
    password: string;
    extension: number;
    caller_id: string;
    db_name: string;
    stripe_token: string;
    plan_duration: number;
    did_cost: number;
    licenses: number;
    amount: number;
    permission: Object;
    plan_uuid: string;
    domain: string;
    token: string;
    access_scope?: string;
    org_id?: string;
}
