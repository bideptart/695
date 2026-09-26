import { User } from "../globalRequest";
import { ICallHandling, ICallHandlingBody } from "../interfaces/requests/ICallHandlingInterface";
export declare class CallHandlingRepository {
    static list: (tenantDbName: string, request: ICallHandling, authUser: User) => Promise<any>;
    static upsert: (tenantDbName: string, request: ICallHandlingBody, authUser: User) => Promise<any>;
    static remove: (tenantDbName: string, uuid: string) => Promise<any>;
    static info: (tenantDbName: string, uuid: string) => Promise<any>;
}
