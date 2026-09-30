import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class QueueController extends BaseController {
    upsert: (request: Request, response: Response) => Promise<Response>;
    templateUpsert: (request: Request, response: Response) => Promise<Response>;
    list: (request: Request, response: Response) => Promise<Response>;
    templateList: (request: Request, response: Response) => Promise<Response>;
    delete: (request: Request, response: Response) => Promise<Response>;
    templateDelete: (request: Request, response: Response) => Promise<Response>;
    templateInfo: (request: Request, response: Response) => Promise<Response>;
    info: (request: Request, response: Response) => Promise<Response>;
    publicInfo: (request: Request, response: Response) => Promise<Response>;
    setAgentQueueStatus: (request: Request, response: Response) => Promise<Response>;
    /** default-api calls this when a person is suspended, reactivated, removed, restored or purged. */
    duty: (request: Request, response: Response) => Promise<Response>;
    saveDutyIdleSettings: (request: Request, response: Response) => Promise<Response>;
    dutyList: (request: Request, response: Response) => Promise<Response>;
    memberState: (request: Request, response: Response) => Promise<Response>;
    queueAgentStatus: (request: Request, response: Response) => Promise<Response | void | Object>;
    getQueueInvolvement: (request: Request, response: Response) => Promise<Response>;
    getRoleBasedQueue: (request: Request, response: Response) => Promise<Response>;
}
