import { AxiosResponse } from "axios";
export declare class SocketApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number);
}
export declare class SocketApiService {
    static callSocketApi: (endpoint: string, method?: string, data?: any) => Promise<AxiosResponse<any>>;
}
