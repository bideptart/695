import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class LeadController extends BaseController {
    serverVersion: (request: Request, response: Response) => Promise<Response | void>;
    leadList: (request: Request, response: Response) => Promise<Response | void>;
    updateLead: (request: Request, response: Response) => Promise<Response>;
    deleteLead: (request: Request, response: Response) => Promise<Response>;
    addLeadCsvXlsx: (request: Request, response: Response) => Promise<Response | void>;
    leadGroupUpsert: (request: Request, response: Response) => Promise<Response>;
    leadGroupList: (request: Request, response: Response) => Promise<Response | void>;
    leadGroupGlobalSearch: (request: Request, response: Response) => Promise<Response | void>;
    leadGroupById: (request: Request, response: Response) => Promise<Response | void>;
    deleteGroup: (request: Request, response: Response) => Promise<Response | void>;
}
