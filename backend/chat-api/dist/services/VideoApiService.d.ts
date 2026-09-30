import { AxiosResponse } from "axios";
import { IUserDataInterface } from "@/interfaces/IUserDataInterface";
export declare class MeetApiError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number);
}
export declare class MeetService {
    static callMeetApi: (endpoint: string, method?: string, data?: any, user?: IUserDataInterface) => Promise<AxiosResponse<any>>;
}
