
import { IAuth, IRequest, IRequestAdmin } from "@/interfaces/IRequest";
import BaseController from "@controllers/BaseController";
import { Response } from "express";
import { CampaignApiError, CampaignApiService } from "@/services/CampaignApiService";
import { ResponseModel } from "@/base/ResponseModel";


export default class CampaignController extends BaseController {
    constructor() {
        super();
    }

    public uploadDnc = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestObj: any = { file: request.file, body: request.body };

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "dnc/upload",
                "POST",
                requestObj,
                req
            );

            return response.status(200).json(campaignApiResponse.data);
        } catch (error: any) {
            if (error instanceof CampaignApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };


    public addNumberToDnc = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "dnc/add",
                "POST",
                requestedData, // Data if it's a POST request
                req
            );

            return response.status(200).json(campaignApiResponse.data);
        } catch (error: any) {
            if (error instanceof CampaignApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };

    public dncNumberList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "dnc/list",
                "POST",
                requestedData, // Data if it's a POST request
                req
            );

            return response.status(200).json(campaignApiResponse.data);
        } catch (error: any) {
            if (error instanceof CampaignApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };

    public removeDnc = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "dnc/remove",
                "DELETE",
                requestedData, // Data if it's a POST request
                req
            );

            return response.status(200).json(campaignApiResponse.data);
        } catch (error: any) {
            if (error instanceof CampaignApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };


}