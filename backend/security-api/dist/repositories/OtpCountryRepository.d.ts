export declare class OtpCountryRepository {
    static bootstrap(requestData: any): Promise<object>;
    static list(): Promise<any[]>;
    static save(requestData: any, actorUuid?: string): Promise<any[]>;
    static check(requestData: any): Promise<object>;
}
