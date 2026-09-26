import express, { Response } from "express";
import { BaseController } from "../controllers/BaseController";
export declare class DepartmentController extends BaseController {
    list: (request: express.Request, response: Response) => Promise<any>;
    upsert: (request: express.Request, response: Response) => Promise<any>;
    remove: (request: express.Request, response: Response) => Promise<any>;
    info: (request: express.Request, response: Response) => Promise<any>;
    roleBasedDepartment: (request: express.Request, response: Response) => Promise<any>;
    setDeleteMemberStatusGroup: (request: express.Request, response: Response) => Promise<any>;
    profileUpdateCall: (request: express.Request, response: Response) => Promise<any>;
}
