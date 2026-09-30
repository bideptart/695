import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class AgentDayController extends BaseController {
    private run;
    summary: (request: Request, response: Response) => Promise<Response>;
    intervals: (request: Request, response: Response) => Promise<Response>;
    breaks: (request: Request, response: Response) => Promise<Response>;
    preview: (request: Request, response: Response) => Promise<Response>;
}
