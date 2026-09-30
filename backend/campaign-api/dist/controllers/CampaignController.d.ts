import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class CampaignController extends BaseController {
    private getRequestUser;
    campaignList: (request: Request, response: Response) => Promise<Response | void>;
    campaignGlobalSearch: (request: Request, response: Response) => Promise<Response | void>;
    campaignUpsert: (request: Request, response: Response) => Promise<Response | void>;
    campaignTemplateList: (request: Request, response: Response) => Promise<Response | void>;
    campaignTemplateUpsert: (request: Request, response: Response) => Promise<Response | void>;
    /**
     * The calling rules for one country, so the campaign screen can show the
     * hours it is about to agree to. Read-only, and it reads the same module
     * the dialer enforces, so the screen cannot promise hours the dialer will
     * not keep.
     */
    campaignCallingRules: (request: Request, response: Response) => Promise<Response | void>;
    deleteCampaignTemplate: (request: Request, response: Response) => Promise<Response | void>;
    campaignDetailByIdTemplate: (request: Request, response: Response) => Promise<Response | void>;
    deleteCampaign: (request: Request, response: Response) => Promise<Response | void>;
    campaignDetailById: (request: Request, response: Response) => Promise<Response | void>;
    campaignRuntimeAnalytics: (request: Request, response: Response) => Promise<Response | void>;
    /** The dialer engine's live board: one campaign, or every running campaign of the company. */
    campaignLiveSnapshot: (request: Request, response: Response) => Promise<Response | void>;
    changeCampaignState: (request: Request, response: Response) => Promise<Response | void>;
    campaignRandomLead: (request: Request, response: Response) => Promise<Response | void>;
    validateAssignedLead: (request: Request, response: Response) => Promise<Response | void>;
    memberCampaign: (request: Request, response: Response) => Promise<Response | void>;
    companyActiveCampaignList: (request: Request, response: Response) => Promise<Response | void>;
    memberCampaignLeadList: (request: Request, response: Response) => Promise<Response | void>;
    contactActivityCallSave: (request: Request, response: Response) => Promise<Response | void>;
    walletUpdateWebhook: (request: Request, response: Response) => Promise<Response | void>;
    contactActivityNoteSave: (request: Request, response: Response) => Promise<Response | void>;
    campaignAiLiveCallTest: (request: Request, response: Response) => Promise<Response | void>;
    liveCallList: (request: Request, response: Response) => Promise<Response | void>;
    activeCampaignListTest: (request: Request, response: Response) => Promise<Response | void>;
    campaignAiAgentDataTest: (request: Request, response: Response) => Promise<Response | void>;
    campaignCallFlowFunnelTest: (request: Request, response: Response) => Promise<Response | void>;
}
