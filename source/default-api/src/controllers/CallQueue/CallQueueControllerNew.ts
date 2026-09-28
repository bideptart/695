import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { CampaignApiError, CampaignApiService } from "@/services/CampaignApiService";
import { ResponseModel } from "@/base/ResponseModel";

export default class callQueueControllerNew extends BaseController {
    constructor() {
        super();
        /* The router hands these methods straight to Express, which calls them
           with no receiver, so anything reaching `this` throws. Binding once
           here fixes every route on this controller. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }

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

    /* Duty (start / break / end shift, ready again) and the duty list: forwarded
       verbatim to campaign-api, which owns the queue-agent rows. */
    public async setAgentDuty(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/agent/duty", request, response);
    }

    public async listAgentDuty(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/agent/duty/list", request, response);
    }

    /* Agent-day reports: forwarded verbatim to campaign-api, which holds the
       duty history. campaign-api decides who may read what (an agent sees
       their own day only). */
    /* Workforce: forwarded verbatim to campaign-api, which decides reach. */
    public async workforceScheduleList(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/workforce/schedule/list", request, response);
    }

    public async workforceScheduleSave(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/workforce/schedule/save", request, response);
    }

    public async workforceSchedulePublish(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/workforce/schedule/publish", request, response);
    }

    public async workforceTimeOffList(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/workforce/timeoff/list", request, response);
    }

    public async workforceTimeOffRequest(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/workforce/timeoff/request", request, response);
    }

    public async workforceTimeOffDecide(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/workforce/timeoff/decide", request, response);
    }

    public async workforceCoverage(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/workforce/coverage", request, response);
    }

    public async agentDaySummary(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/agent-day/summary", request, response);
    }

    public async agentDayIntervals(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/agent-day/intervals", request, response);
    }

    public async agentDayBreaks(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/agent-day/breaks", request, response);
    }

    public async agentDayPreview(request: IRequest, response: Response) {
        return this.forwardToCampaignApi("queue/agent-day/preview", request, response);
    }

    private async forwardToCampaignApi(path: string, request: IRequest, response: Response) {
        try {
            const req = request.auth as IAuth;
            const campaignApiResponse = await CampaignApiService.callCampaignApi(path, "POST", request.body, req);
            return response.status(200).json(campaignApiResponse.data);
        } catch (error: any) {
            if (error instanceof CampaignApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({ success: false, error: { message: error?.message, service: error?.service } }),
                );
            }
            return response.status(500).send(new ResponseModel({ success: false, error: { message: `${error?.message}` } }));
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
