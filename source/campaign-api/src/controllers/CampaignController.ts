import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { CampaignRepository } from "@/repositories/CampaignRepository";
import { LiveCallRepository } from "@/repositories/LiveCallRepository";
import { DialerEngine } from "@/services/dialer/DialerEngine";
import { IUser } from "@/RequestWithUser";
import { HttpException } from "@/utils/HttpException";
import { Request, Response } from "express";


export class CampaignController extends BaseController {
    private getRequestUser(request: Request): IUser {
        if (!request.user) {
            throw new HttpException(401, "Unauthorized");
        }

        return request.user;
    }

    public campaignList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignList(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign list retrieved successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignGlobalSearch = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignGlobalSearch(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result,
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignUpsert = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignUpsert(request.body, user);
            const message = result && typeof result === "object" && "leadAssignmentQueued" in result
                && (result as any).leadAssignmentQueued
                ? "Campaign saved successfully. Lead assignment is processing in background"
                : "Campaign saved successfully";

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message,
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignTemplateList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignTemplateList(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign template list retrieved successfully',
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignTemplateUpsert = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignTemplateUpsert(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign template saved successfully',
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public deleteCampaignTemplate = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.deleteCampaignTemplate(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign template deleted successfully',
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignDetailByIdTemplate = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignDetailByIdTemplate(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Template campaign detail retrieved successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public deleteCampaign = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.deleteCampaign(request.body, user);
            const message = result && typeof result === "object" && "cleanupQueued" in result
                && (result as any).cleanupQueued
                ? "Campaign deleted successfully. Cleanup is processing in background"
                : "Campaign deleted successfully";

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message,
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignDetailById = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignDetailById(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign detail retrieved successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignRuntimeAnalytics = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignRuntimeAnalytics(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign runtime analytics retrieved successfully',
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    /** The dialer engine's live board: one campaign, or every running campaign of the company. */
    public campaignLiveSnapshot = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const campaignId = String(request.body?.campaignId || "").trim();
            const result = campaignId
                ? DialerEngine.snapshot(campaignId)
                : DialerEngine.snapshotsForCompany(String(user.company_uuid));
            if (campaignId && result && String(result?.campaignId) !== campaignId) {
                throw new HttpException(404, "Campaign is not running.");
            }
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Live campaign board',
                        result,
                        engine: { enabled: DialerEngine.enabled, dryRun: DialerEngine.dryRun },
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public changeCampaignState = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.changeCampaignState(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign state changed successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignRandomLead = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.campaignRandomLead(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign leads retrieved successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public validateAssignedLead = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.validateAssignedLead(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: result.message,
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public memberCampaign = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.memberCampaign(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign list retrieved successfully', // Member's campaign list
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public companyActiveCampaignList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.companyActiveCampaignList(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Active campaign list retrieved successfully',
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public memberCampaignLeadList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.memberCampaignLeadList(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Campaign member leads retrieved successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public contactActivityCallSave = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await CampaignRepository.contactActivityCallSave(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Success',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }
    
    public walletUpdateWebhook = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await CampaignRepository.walletUpdateWebhook(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Success',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public contactActivityNoteSave = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const user = this.getRequestUser(request);
            const result = await CampaignRepository.contactActivityNoteSave(request.body, user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Success',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignAiLiveCallTest = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LiveCallRepository.campaignAiLiveCall(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Success',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }
    
    public liveCallList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LiveCallRepository.liveCallList(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Success',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public activeCampaignListTest = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LiveCallRepository.activeCampaignList(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Success',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignAiAgentDataTest = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LiveCallRepository.campaignAiAgentData(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Success',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public campaignCallFlowFunnelTest = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LiveCallRepository.campaignCallFlowFunnel(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Success',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

}
