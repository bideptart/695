import { BaseController } from "@/base/BaseController";
import CommonHelper from "@/helpers/CommonHelper";
import { CampaignRepository } from "@/repositories/CampaignRepository";
import { IUser } from "@/RequestWithUser";
import { Request, Response } from "express";

export class CampaignSocketController extends BaseController {
    public campaignPreviewContactList = async (request: Request, response: Response): Promise<Response | void | Object> => {
        try {
            let user: IUser = CommonHelper.createUserObject(request.body);
            console.log("🚀 ~ CampaignSocketController ~ user:", user)
            let result = await CampaignRepository.getCampaignAssignmentsForUsers(
                request.body,
                user,
            );
            console.log("🚀 ~ CampaignSocketController ~ result:", result)

            return result;
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };

    public campaignRandomLead = async (
        request: Request,
        response: Response,
    ): Promise<Response | void | Object> => {
        let user: IUser = CommonHelper.createUserObject(request.body);
        void response;
        try {
            const result = await CampaignRepository.campaignRandomLead(
                request.body,
                user,
            );

            return result;
        } catch {
            // return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public campaignContactDetails = async (
        request: Request,
        response: Response,
    ): Promise<Response | Object> => {
        let user: IUser = CommonHelper.createUserObject(request.body);
        try {
            const result = await CampaignRepository.campaignContactDetails(
                request.body,
                user,
            );

            return result;
        } catch (error: unknown) {
            const errObject =
                error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };

    public systemPredictiveLeadRequest = async (
        request: Request,
        response: Response,
    ): Promise<Response | void | Object> => {
        let reqBody = request.body;
        let user: IUser = CommonHelper.createUserObject(reqBody);
        try {
            const result = await CampaignRepository.systemPredictiveLeadRequest(
                reqBody,
                user,
            );

            return result;
        } catch (error: unknown) {
            const errObject =
                error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };

    public saveCampaignAgentActivity = async (
        request: Request,
        response: Response,
    ): Promise<Response | void | Object> => {
        let user: IUser = CommonHelper.createUserObject(request.body);
        try {
            const result = await CampaignRepository.saveCampaignAgentActivity(
                request.body,
                user,
            );

            return result;
        } catch (error: unknown) {
            const errObject =
                error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };

    public campaignSkipLead = async (
        request: Request,
        response: Response,
    ): Promise<Response | void | Object> => {
        let user: IUser = CommonHelper.createUserObject(request.body);
        try {
            const result = await CampaignRepository.campaignSkipLead(
                request.body,
                user,
            );

            return result;
        } catch (error: unknown) {
            const errObject =
                error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };

    public campaignEventLogs = async (
        request: Request,
        response: Response,
    ): Promise<Response | void | Object> => {
        try {
            const result = await CampaignRepository.campaignEventLogs(request.body);

            return result;
        } catch (error: unknown) {
            const errObject =
                error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };

    public campaignLeadWrap = async (
        request: Request,
        response: Response,
    ): Promise<Response | void | Object> => {
        try {
            const user: IUser = CommonHelper.createUserObject(request.body);
            const result = await CampaignRepository.campaignLeadWrap(request.body, user);

            return result;
        } catch (error: unknown) {
            const errObject =
                error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };

    public agentCallCompleted = async (
        request: Request,
        response: Response,
    ): Promise<Response | void | Object> => {
        try {
            return [];
        } catch (error: unknown) {
            const errObject =
                error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };
}
