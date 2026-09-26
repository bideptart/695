import { AxiosResponse } from "axios";
export declare class TenantApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number);
}
export declare class DirectTenantApiService {
    static callTenantApi: (endpoint: string, method?: string, data?: any) => Promise<AxiosResponse<any>>;
}
