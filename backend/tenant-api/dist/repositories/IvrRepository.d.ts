import { IvrDeleteRequest, IvrListRequest, IvrRequest } from "../interfaces/requests/IvrRequest";
import Ivr from "../models/IvrModel";
export declare class IvrRepository {
    static upsertIvr: (tenantDbName: string, tenantUserUuid: string, ivrData: IvrRequest) => Promise<Ivr | string | null>;
    static ivrList: (tenantDbName: string, ivrData: IvrListRequest) => Promise<any | null>;
    static ivrDelete: (tenantDbName: string, ivrData: IvrDeleteRequest) => Promise<any>;
    static ivrInfo: (tenantDbName: string, uuid: string) => Promise<any>;
    static setDeleteMemberStatusIvr: (tenantDbName: string, request: any) => Promise<any>;
}
