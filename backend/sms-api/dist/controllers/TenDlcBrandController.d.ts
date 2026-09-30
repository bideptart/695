import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class TendDlcBrandController extends BaseController {
    creatBrand: (request: Request, response: Response) => Promise<any>;
    deleteBrand: (request: Request, response: Response) => Promise<any>;
    creatBrandCampaign: (request: Request, response: Response) => Promise<any>;
    deleteCampaignBrand: (request: Request, response: Response) => Promise<any>;
    addResellerBrand: (request: Request, response: Response) => Promise<any>;
    getAllEntityType: (request: Request, response: Response) => Promise<any>;
    getUsecase: (request: Request, response: Response) => Promise<any>;
    getMnoBrandQulificationUsecase: (request: Request, response: Response) => Promise<any>;
    getAllVertical: (request: Request, response: Response) => Promise<any>;
    getCountry: (request: Request, response: Response) => Promise<any>;
    getstockExchange: (request: Request, response: Response) => Promise<any>;
    putWebhook: (request: Request, response: Response) => Promise<any>;
    getBrandList: (request: Request, response: Response) => Promise<any>;
    getCampaignBrandList: (request: Request, response: Response) => Promise<any>;
    tenDlcBrandVerified: (request: Request, response: Response) => Promise<any>;
    getResellerBrandList: (request: Request, response: Response) => Promise<any>;
    deleteResellerBrand: (request: Request, response: Response) => Promise<any>;
    setIdentityStatus: (request: Request, response: Response) => Promise<any>;
    getConnectivityPartners: (request: Request, response: Response) => Promise<any>;
}
