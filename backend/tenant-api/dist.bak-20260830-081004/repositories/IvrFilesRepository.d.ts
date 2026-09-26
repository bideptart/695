import { IvrFilesDeleteRequest, IvrFilesListRequest, IvrFilesRequest, UpdateIvrFilesRequest } from "../interfaces/requests/IvrFilesRequest";
import Greeting from "../models/GreetingModel";
export declare class IvrFilesRepository {
    static createGreeting: (tenantDbName: string, tenantUserUuid: string, greetingData: IvrFilesRequest) => Promise<Greeting | null>;
    static updateGreeting: (tenantDbName: string, tenantUserUuid: string, greetingData: UpdateIvrFilesRequest) => Promise<Greeting | null | boolean>;
    static greetingList: (tenantDbName: string, tenantUserUuid: string, greetingData: IvrFilesListRequest) => Promise<any | null>;
    static deleteGreeting: (tenantDbName: string, tenantUserUuid: string, greetingData: IvrFilesDeleteRequest) => Promise<any>;
}
