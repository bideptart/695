export declare class AlertRepository {
    static list(requestData: any): Promise<object>;
    static detail(uuid: string): Promise<object>;
    static rules(): Promise<object>;
    static saveRules(requestData: any, actorUuid: string): Promise<object>;
    static recipients(): Promise<object>;
    static saveRecipients(requestData: any, actorUuid: string): Promise<object>;
    static acknowledge(uuid: string, actorUuid: string): Promise<object>;
    static resolve(uuid: string, actorUuid: string): Promise<object>;
    static releaseBlock(uuid: string, actorUuid: string): Promise<object>;
    private static updateStatus;
}
