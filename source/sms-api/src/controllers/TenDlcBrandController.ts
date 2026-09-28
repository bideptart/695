import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { SmsRepository } from "@/repositories/SmsRepository";
import { IDeleteSmsRequest, IOverviewStatsRequest, ISmsNotificationRequest, ISmsOmniRequest, ISmsRequest } from "@/interfaces/ISmsRequest";
import { RequestWithUser } from "@/RequestWithUser";
import { TendDlcBrandRepository } from "@/repositories/TendDlcBrandRepository";
import CommonHelper from "@/helpers/CommonHelper";

export class TendDlcBrandController extends BaseController {



    public creatBrand = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData = request.body;
            const result = await TendDlcBrandRepository.creatBrand(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public deleteBrand = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData = request.body;
            //const result = await TendDlcBrandRepository.creatBrand(requestData, req?.user);
            const result = await TendDlcBrandRepository.deleteBrand(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public creatBrandCampaign = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData = request.body;
            requestData.ip_address= await CommonHelper.getClientIp(req);
            requestData.user_agent= request?.headers['user-agent'] || 'Unknown';
            const result = await TendDlcBrandRepository.creatBrandCampaign(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public deleteCampaignBrand = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData = request.body;

            const result = await TendDlcBrandRepository.deleteCampaignBrand(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public addResellerBrand = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData = request.body;
            const result = await TendDlcBrandRepository.addResellerBrand(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getAllEntityType = async (request: Request, response: Response): Promise<any> => {
        try {

            const result = await TendDlcBrandRepository.getAllEntityType();
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getUsecase = async (request: Request, response: Response): Promise<any> => {
        try {

            const result = await TendDlcBrandRepository.getUsecase();
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getMnoBrandQulificationUsecase = async (request: Request, response: Response): Promise<any> => {
        try {

            const result = await TendDlcBrandRepository.getMnoBrandQulificationUsecase(request.body);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getAllVertical = async (request: Request, response: Response): Promise<any> => {
        try {

            const result = await TendDlcBrandRepository.getAllVertical();
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getCountry = async (request: Request, response: Response): Promise<any> => {
        try {

            const result = await TendDlcBrandRepository.getCountry();
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };
    public getstockExchange = async (request: Request, response: Response): Promise<any> => {
        try {

            const result = await TendDlcBrandRepository.getstockExchange();
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public putWebhook = async (request: Request, response: Response): Promise<any> => {
        try {
            //const req = request as RequestWithUser;
            const requestData = request.body;
            //const result = await TendDlcBrandRepository.creatBrand(requestData, req?.user);
            const result = await TendDlcBrandRepository.putWebhook(requestData);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getBrandList = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: any = request.body;
            const result = await TendDlcBrandRepository.getBrandList(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getCampaignBrandList = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: any = request.body;
            const result = await TendDlcBrandRepository.getCampaignBrandList(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public tenDlcBrandVerified = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: any = request.body;

            const result = await TendDlcBrandRepository.tenDlcBrandVerified(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getResellerBrandList = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: any = request.body;
            const result = await TendDlcBrandRepository.getResellerBrandList(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public deleteResellerBrand = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData = request.body;

            const result = await TendDlcBrandRepository.deleteResellerBrand(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public setIdentityStatus = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData = request.body;

            const result = await TendDlcBrandRepository.setIdentityStatus(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getConnectivityPartners = async (request: Request, response: Response): Promise<any> => {
        try {

            const result = await TendDlcBrandRepository.getConnectivityPartners();
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };


}
