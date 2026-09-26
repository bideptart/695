import { AxiosResponse } from "axios";
export declare class crmApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number);
}
export declare class CRMApiService {
    static callCRMApi: (endpoint: string, method?: string, data?: any, user?: any) => Promise<AxiosResponse<any>>;
}
