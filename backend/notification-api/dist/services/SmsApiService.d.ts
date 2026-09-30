import { AxiosResponse } from "axios";
import { IUser } from "@/RequestWithUser";
export declare class SmsApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number);
}
export declare class SmsApiService {
    static callSmsApi: (endpoint: string, method?: string, data?: any, user?: IUser) => Promise<AxiosResponse<any>>;
}
