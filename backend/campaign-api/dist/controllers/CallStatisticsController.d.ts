import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class CallStatisticsController extends BaseController {
    private getRequestUser;
    callStatisticsList: (request: Request, response: Response) => Promise<Response | void>;
    retryCallLogList: (request: Request, response: Response) => Promise<Response | void>;
    /** Per campaign per day against the abandon cap, and per number per day. */
    complianceReport: (request: Request, response: Response) => Promise<Response | void>;
    callStatisticsCampaignList: (request: Request, response: Response) => Promise<Response | void>;
    memberCallsReport: (request: Request, response: Response) => Promise<Response | void>;
}
