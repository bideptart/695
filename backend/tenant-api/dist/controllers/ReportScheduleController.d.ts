import express, { Response } from "express";
import { BaseController } from "./BaseController";
export declare class ReportScheduleController extends BaseController {
    private fail;
    private requireAdmin;
    private requireUuid;
    private ok;
    list: (request: express.Request, response: Response) => Promise<any>;
    get: (request: express.Request, response: Response) => Promise<any>;
    create: (request: express.Request, response: Response) => Promise<any>;
    update: (request: express.Request, response: Response) => Promise<any>;
    toggle: (request: express.Request, response: Response) => Promise<any>;
    remove: (request: express.Request, response: Response) => Promise<any>;
    runNow: (request: express.Request, response: Response) => Promise<any>;
}
