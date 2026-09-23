import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { CampaignApiError, CampaignApiService } from "@/services/CampaignApiService";
import { ResponseModel } from "@/base/ResponseModel";
import { cleanUpQueueReferences } from "@/services/QueueReferenceCleanup";
import { countCleanup } from "@/helpers/queueRemoval";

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

            /* Deleting a queue used to clean up nothing, so every number, menu
               key and fallback that named it was left pointing at an id that
               no longer resolves. The clean-up runs FIRST and the delete LAST:
               a failure here leaves the queue alive and repairable rather than
               gone with references dangling. See QueueReferenceCleanup. */
            const queueId = String(requestedData?.uuid ?? "").trim();
            const cleanup = await cleanUpQueueReferences({
                queueId,
                company_uuid: String((req as any)?.company_uuid ?? ""),
                db_name: (req as any)?.db_name,
            });
            if (countCleanup(cleanup)) {
                console.log(
                    `removeCallQueue: emptied the slots that named queue ${queueId}:`,
                    JSON.stringify(cleanup),
                );
            }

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
