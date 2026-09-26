import express, { Response } from "express";
import { BaseController } from "../controllers/BaseController";
export declare class IvrController extends BaseController {
    upsertIvr: (request: express.Request, response: Response) => Promise<any>;
    ivrList: (request: express.Request, response: Response) => Promise<any>;
    ivrDelete: (request: express.Request, response: Response) => Promise<any>;
    ivrInfo: (request: express.Request, response: Response) => Promise<any>;
    setDeleteMemberStatusIvr: (request: express.Request, response: Response) => Promise<any>;
}
