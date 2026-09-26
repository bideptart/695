import express, { Response } from "express";
import { BaseController } from "../controllers/BaseController";
export declare class ContactController extends BaseController {
    list: (request: express.Request, response: Response) => Promise<any>;
    bulkUpsert: (request: express.Request, response: Response) => Promise<any>;
    upsert: (request: express.Request, response: Response) => Promise<any>;
    remove: (request: express.Request, response: Response) => Promise<any>;
    markFav: (request: express.Request, response: Response) => Promise<any>;
    info: (request: express.Request, response: Response) => Promise<any>;
}
