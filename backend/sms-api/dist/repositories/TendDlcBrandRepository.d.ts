import { IUser } from "@/RequestWithUser";
import { IAddResellerBrandRequest, ICreateBrandRequest, ICreateCampaignBrandRequest, IDeleteBrandRequest, IDeleteCampaignBrandRequest, IDeleteResellerBrandRequest, IMnoCampaignBrandUsecaseRequest, ISetIdentityStatusRequest } from "@/interfaces/IBrandRequest";
export declare class TendDlcBrandRepository {
    static basicAuthHeader: string;
    static creatBrand(requestData: ICreateBrandRequest, userData: IUser): Promise<any>;
    static deleteBrand(requestData: IDeleteBrandRequest, userData: IUser): Promise<any>;
    static creatBrandCampaign(requestData: ICreateCampaignBrandRequest, userData: IUser): Promise<any>;
    static deleteCampaignBrand(requestData: IDeleteCampaignBrandRequest, userData: IUser): Promise<any>;
    static addResellerBrand(requestData: IAddResellerBrandRequest, userData: IUser): Promise<any>;
    static getAllEntityType(): Promise<any>;
    static getUsecase(): Promise<any>;
    static getMnoBrandQulificationUsecase(requestData: IMnoCampaignBrandUsecaseRequest): Promise<any>;
    static getAllVertical(): Promise<any>;
    static getCountry(): Promise<any>;
    static getstockExchange(): Promise<any>;
    static putWebhook(requestData: any): Promise<any>;
    static getBrandList(requestData: any, userData: any): Promise<object>;
    static getCampaignBrandList(requestData: any, userData: any): Promise<object>;
    static tenDlcBrandVerified(requestData: any, userData: any): Promise<any>;
    static getResellerBrandList(requestData: any, userData: any): Promise<object>;
    static deleteResellerBrand(requestData: IDeleteResellerBrandRequest, userData: IUser): Promise<any>;
    static setIdentityStatus(requestData: ISetIdentityStatusRequest, userData: IUser): Promise<any>;
    static getConnectivityPartners(): Promise<any>;
}
