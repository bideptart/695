import express, { Response } from "express";
import { BaseController } from "../controllers/BaseController";
export declare class ForwardingActionController extends BaseController {
    forwardingActionList: (request: express.Request, response: Response) => Promise<any>;
}
