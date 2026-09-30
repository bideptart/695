import { IUser } from "@/RequestWithUser";
export declare class SmsTemplateRepository {
    static list(requestData: any, userData: IUser): Promise<object>;
    static get(requestData: any, userData: IUser): Promise<object>;
    static create(requestData: any, userData: IUser): Promise<object>;
    static update(requestData: any, userData: IUser): Promise<object>;
    static remove(requestData: any, userData: IUser): Promise<object>;
}
export default SmsTemplateRepository;
