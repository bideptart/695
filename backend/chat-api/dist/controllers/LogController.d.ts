import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class LogController extends BaseController {
    private readonly logsFolder;
    constructor();
    getLogs: (request: Request, response: Response) => Promise<any>;
    getLogFiles: (request: Request, response: Response) => Promise<any>;
    getLogOfFile: (request: Request, response: Response) => Promise<any>;
}
