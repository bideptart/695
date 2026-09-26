import express, { Response } from "express";
import { BaseController } from "../controllers/BaseController";
export declare class CompanySettingsController extends BaseController {
    private fail;
    list: (request: express.Request, response: Response) => Promise<any>;
    get: (request: express.Request, response: Response) => Promise<any>;
    save: (request: express.Request, response: Response) => Promise<any>;
    history: (request: express.Request, response: Response) => Promise<any>;
    /**
     * The folded company rules plus a per-rule flag summary, so another service
     * can seed or lock a person's settings without reading the tenant database
     * itself. Never fails on a missing record: that is "no rules".
     */
    policy: (request: express.Request, response: Response) => Promise<any>;
}
