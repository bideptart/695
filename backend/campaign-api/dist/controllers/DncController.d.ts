import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class DncController extends BaseController {
    verifyDnc: (request: Request, response: Response) => Promise<Response | void>;
    syncFtcDnc: (request: Request, response: Response) => Promise<Response | void>;
    addNumberToDnc: (request: Request, response: Response) => Promise<Response | void>;
    dncList: (request: Request, response: Response) => Promise<Response | void>;
    removeDnc: (request: Request, response: Response) => Promise<Response | void>;
    addDncCsvXlsx: (request: Request, response: Response) => Promise<Response | void>;
}
