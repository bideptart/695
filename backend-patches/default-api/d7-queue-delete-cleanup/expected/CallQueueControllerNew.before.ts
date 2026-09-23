import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { CampaignApiError, CampaignApiService } from "@/services/CampaignApiService";
import { ResponseModel } from "@/base/ResponseModel";

export default class callQueueControllerNew extends BaseController {
    public async callQueueSave(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "queue/upsert",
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
    }

    public async getCallQueueList(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "queue/list",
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
    }

    public async getCallQueueDetail(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "queue/info",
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
    }

    public async removeCallQueue(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "queue/delete",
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
    }

    public async getRoleBasedQueue(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "queue/role-based-queue",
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
    }

    public async getQueueInvolvement(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "queue/queue-involvement",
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
    }

    public async setAgentQueueStatus(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "queue/agent/status",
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
    }

    public async saveCallNotesDisposition(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "notes-disposition/save",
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
    }

    public async listCallNotesDisposition(request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const campaignApiResponse = await CampaignApiService.callCampaignApi(
                "notes/list",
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
    }
}
