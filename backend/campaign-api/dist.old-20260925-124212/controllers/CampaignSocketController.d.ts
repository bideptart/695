import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class CampaignSocketController extends BaseController {
    campaignPreviewContactList: (request: Request, response: Response) => Promise<Response | void | Object>;
    campaignRandomLead: (request: Request, response: Response) => Promise<Response | void | Object>;
    campaignContactDetails: (request: Request, response: Response) => Promise<Response | Object>;
    systemPredictiveLeadRequest: (request: Request, response: Response) => Promise<Response | void | Object>;
    saveCampaignAgentActivity: (request: Request, response: Response) => Promise<Response | void | Object>;
    campaignSkipLead: (request: Request, response: Response) => Promise<Response | void | Object>;
    campaignEventLogs: (request: Request, response: Response) => Promise<Response | void | Object>;
    campaignLeadWrap: (request: Request, response: Response) => Promise<Response | void | Object>;
    agentCallCompleted: (request: Request, response: Response) => Promise<Response | void | Object>;
}
