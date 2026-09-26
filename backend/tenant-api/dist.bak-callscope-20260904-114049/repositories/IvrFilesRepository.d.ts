import { IvrFilesByFilenameRequest, IvrFilesCaller, IvrFilesDeleteRequest, IvrFilesListRequest, IvrFilesRequest, UpdateIvrFilesRequest } from "../interfaces/requests/IvrFilesRequest";
import Greeting from "../models/GreetingModel";
export declare class IvrFilesRepository {
    static createGreeting: (tenantDbName: string, tenantUserUuid: string, greetingData: IvrFilesRequest) => Promise<Greeting | null>;
    static updateGreeting: (tenantDbName: string, tenantUserUuid: string, greetingData: UpdateIvrFilesRequest) => Promise<Greeting | null | boolean>;
    static greetingList: (tenantDbName: string, tenantUserUuid: string, greetingData: IvrFilesListRequest) => Promise<any | null>;
    static findByFilename: (tenantDbName: string, request: IvrFilesByFilenameRequest) => Promise<Greeting | null>;
    /**
     * Delete one row, if the caller may.
     *
     * The rule (helpers/mediaOwnership.ts): an admin may delete any recording in
     * the company; anyone else only what they uploaded; stock recordings never.
     * Returns the row that was removed so the caller can take the file down too.
     */
    static deleteGreeting: (tenantDbName: string, caller: IvrFilesCaller, greetingData: IvrFilesDeleteRequest) => Promise<any>;
}
