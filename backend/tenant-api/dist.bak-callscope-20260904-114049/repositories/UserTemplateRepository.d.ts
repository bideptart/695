import { User } from "../globalRequest";
import { IUserTemplate, IUserTemplateBody } from "../interfaces/requests/IUserTemplateInterface";
export declare class UserTemplateRepository {
    static list: (tenantDbName: string, request: IUserTemplate, authUser: User) => Promise<any>;
    static upsert: (tenantDbName: string, request: IUserTemplateBody, authUser: User) => Promise<any>;
    static remove: (tenantDbName: string, uuid: string) => Promise<any>;
    static info: (tenantDbName: string, uuid: string) => Promise<any>;
}
