import { AxiosResponse } from "axios";
export declare class NotificationApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number);
}
export declare class NotificationApiService {
    static callNotificationApi: (endpoint: string, method?: string, data?: any, user?: any) => Promise<AxiosResponse<any>>;
}
