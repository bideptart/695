import { Request, Response } from "express";
import { BaseController } from "./BaseController";
export declare class ReportController extends BaseController {
    callHistory: (request: Request, response: Response) => Promise<any>;
    localCallList: (request: Request, response: Response) => Promise<any>;
    callList: (request: Request, response: Response) => Promise<any>;
    phoneCallList: (request: Request, response: Response) => Promise<any>;
    callAnalytics: (request: Request, response: Response) => Promise<any>;
    inboundCalls: (request: Request, response: Response) => Promise<any>;
    callVolume: (request: Request, response: Response) => Promise<any>;
    reportAgents: (request: Request, response: Response) => Promise<any>;
    callQueueList: (request: Request, response: Response) => Promise<any>;
    callQueueSeries: (request: Request, response: Response) => Promise<any>;
    callQueue: (request: Request, response: Response) => Promise<any>;
    callListStats: (request: Request, response: Response) => Promise<any>;
    callGraph: (request: Request, response: Response) => Promise<any>;
    callHistoryById: (request: Request, response: Response) => Promise<any>;
    callHistoryDelete: (request: Request, response: Response) => Promise<any>;
    sendVoicemail: (request: Request, response: Response) => Promise<any>;
    sendEmailWebhook: (request: Request, response: Response) => Promise<any>;
    callContactActivity: (request: Request, response: Response) => Promise<any>;
}
