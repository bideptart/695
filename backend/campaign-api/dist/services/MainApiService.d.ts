import { AxiosResponse } from "axios";
export declare class MainApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number);
}
export declare class MainApiService {
    static callMainApi: (endpoint: string, method?: string, token?: any, data?: any) => Promise<AxiosResponse<any>>;
}
