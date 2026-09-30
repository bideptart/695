import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class SalesforceController extends BaseController {
    Auth: (request: Request, response: Response) => Promise<any>;
    getToken: (request: Request, response: Response) => Promise<any>;
    callback: (request: Request, response: Response) => Promise<any>;
    createContact: (request: Request, response: Response) => Promise<any>;
    updateContact: (request: Request, response: Response) => Promise<any>;
    getContact: (request: Request, response: Response) => Promise<any>;
    listContacts: (request: Request, response: Response) => Promise<any>;
    removeContact: (request: Request, response: Response) => Promise<any>;
    searchContact: (request: Request, response: Response) => Promise<any>;
    accountDetail: (request: Request, response: Response) => Promise<any>;
    isConnected: (request: Request, response: Response) => Promise<any>;
    disconnect: (request: Request, response: Response) => Promise<any>;
    createCallLog: (request: Request, response: Response) => Promise<any>;
    webhook: (request: Request, response: Response) => Promise<any>;
    private successResponse;
    private handleControllerError;
}
