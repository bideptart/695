import express, { Response } from "express";
import { BaseController } from "../controllers/BaseController";
export declare class UserController extends BaseController {
    userInvolvement: (request: express.Request, response: Response) => Promise<any>;
    tenantCompanyList: (request: express.Request, response: Response) => Promise<any>;
}
