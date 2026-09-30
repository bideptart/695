import { User } from "../globalRequest";
export declare class DepartmentRepository {
    static list: (tenantDbName: any, request: any, authUser: any) => Promise<any>;
    static departmentInvolvement: (tenantDbName: any, request: any, authUser: any) => Promise<any>;
    static upsert: (tenantDbName: any, request: any, authUser: any) => Promise<any>;
    static remove: (tenantDbName: any, uuid: any) => Promise<any>;
    static info: (tenantDbName: any, uuid: any) => Promise<any>;
    static roleBasedDepartment: (tenantDbName: any, user: User) => Promise<any>;
    static setDeleteMemberStatusGroup: (tenantDbName: string, request: any, uuid: string) => Promise<boolean>;
    static profileUpdateCall: (tenantDbName: any, requestData: any) => Promise<any>;
}
