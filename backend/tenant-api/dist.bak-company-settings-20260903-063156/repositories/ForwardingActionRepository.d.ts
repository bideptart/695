export declare class ForwardingActionRepository {
    private static siteFilter;
    static forwardingActionList: (tenantDbName: any, request: any, authUser: any) => Promise<any>;
    static upsert: (tenantDbName: any, request: any, authUser: any) => Promise<any>;
    static remove: (tenantDbName: any, uuid: any) => Promise<any>;
    static info: (tenantDbName: any, uuid: any) => Promise<any>;
}
