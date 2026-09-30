import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class ZenddeskController extends BaseController {
    Auth: (request: Request, response: Response) => Promise<any>;
    getToken: (request: Request, response: Response) => Promise<any>;
    getContacts: (request: Request, response: Response) => Promise<any>;
    createContact: (request: Request, response: Response) => Promise<any>;
    getContactById: (request: Request, response: Response) => Promise<any>;
    updateContact: (request: Request, response: Response) => Promise<any>;
    deleteContact: (request: Request, response: Response) => Promise<any>;
    upsertContact: (request: Request, response: Response) => Promise<any>;
    webhook: (request: Request, response: Response) => Promise<any>;
    private success;
    private handleControllerError;
}
