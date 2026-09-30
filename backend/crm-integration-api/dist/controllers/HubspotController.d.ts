import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class HubspotController extends BaseController {
    Auth: (request: Request, response: Response) => Promise<any>;
    getToken: (request: Request, response: Response) => Promise<any>;
    createContact: (request: Request, response: Response) => Promise<any>;
    updateContact: (request: Request, response: Response) => Promise<any>;
    searchContact: (request: Request, response: Response) => Promise<any>;
    removeContact: (request: Request, response: Response) => Promise<any>;
    searchContactMultiple: (request: Request, response: Response) => Promise<any>;
    searchContactByObjectId: (request: Request, response: Response) => Promise<any>;
    contactInfo: (request: Request, response: Response) => Promise<any>;
    isConnected: (request: Request, response: Response) => Promise<any>;
    disconnect: (request: Request, response: Response) => Promise<any>;
    logCall: (request: Request, response: Response) => Promise<any>;
    createMultipleContacts: (request: Request, response: Response) => Promise<any>;
    accountDetail: (request: Request, response: Response) => Promise<any>;
    accountDetailHubspot: (request: Request, response: Response) => Promise<any>;
    dialerConfiguration: (request: Request, response: Response) => Promise<any>;
    dialerConfigurationDelete: (request: Request, response: Response) => Promise<any>;
    uploadCallRecord: (request: Request, response: Response) => Promise<any>;
    createCallLog: (request: Request, response: Response) => Promise<any>;
    webhook: (request: Request, response: Response) => Promise<any>;
    findContactByPhone: (request: Request, response: Response) => Promise<any>;
    private success;
    private handleControllerError;
}
