import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class MondayController extends BaseController {
    private parseStructuredPayloadFromString;
    private normalizeMondayPayload;
    private getChallengeFromPayload;
    mondayWebhook: (request: Request, response: Response) => Promise<any>;
    Auth: (request: Request, response: Response) => Promise<any>;
    getToken: (request: Request, response: Response) => Promise<any>;
    callback: (request: Request, response: Response) => Promise<any>;
    createContact: (request: Request, response: Response) => Promise<any>;
    updateContact: (request: Request, response: Response) => Promise<any>;
    getContacts: (request: Request, response: Response) => Promise<any>;
    removeContact: (request: Request, response: Response) => Promise<any>;
    syncContacts: (request: Request, response: Response) => Promise<any>;
    isConnected: (request: Request, response: Response) => Promise<any>;
    disconnect: (request: Request, response: Response) => Promise<any>;
    createCallLog: (request: Request, response: Response) => Promise<any>;
    private success;
    private handleControllerError;
}
