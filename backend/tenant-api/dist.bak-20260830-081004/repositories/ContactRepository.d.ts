import { User } from "../globalRequest";
import { IContact, IContactBody } from "../interfaces/requests/IContactInterface";
export declare class ContactRepository {
    static list: (tenantDbName: string, request: IContact, authUser: User) => Promise<any>;
    static bulkUpsert: (tenantDbName: string, request: IContactBody, authUser: User) => Promise<any>;
    static upsert: (tenantDbName: string, request: IContactBody, authUser: User) => Promise<any>;
    static remove: (tenantDbName: string, uuid: string) => Promise<any>;
    static markFav: (tenantDbName: string, uuid: string) => Promise<any>;
    static info: (tenantDbName: string, phone: string) => Promise<any>;
}
