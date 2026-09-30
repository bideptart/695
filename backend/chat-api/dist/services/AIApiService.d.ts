export declare class AIApiError extends Error {
    statusCode: number;
    service: string;
    constructor(message: string, statusCode: number);
}
export declare class AIApiService {
    private static request;
    static callAIProcess(action: string, postData?: Record<string, any>): Promise<any>;
    static getCallAIProcess(action: string): Promise<any>;
}
