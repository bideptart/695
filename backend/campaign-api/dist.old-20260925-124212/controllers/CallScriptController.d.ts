import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class CallScriptController extends BaseController {
    serverVersion: (request: Request, response: Response) => Promise<Response | void>;
    upsert: (request: Request, response: Response) => Promise<Response>;
    delete: (request: Request, response: Response) => Promise<Response>;
    list: (request: Request, response: Response) => Promise<Response | void>;
    callScriptById: (request: Request, response: Response) => Promise<Response | void>;
}
