export declare class AlertApiService {
    private static getBaseUrl;
    private static getHeaders;
    private static extractResult;
    private static request;
    static ingestAlert(data: any): Promise<any>;
    static checkActionBlock(data: any): Promise<any>;
    static evaluateAction(data: any): Promise<any>;
}
