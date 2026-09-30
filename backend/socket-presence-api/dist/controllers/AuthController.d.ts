import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class AuthController extends BaseController {
    serverVersion: (request: Request, response: Response) => Promise<void>;
    handleQueueTask: (request?: Request, response?: Response) => Promise<void>;
    accountDelete: (request?: Request, response?: Response) => Promise<Response<any, Record<string, any>>>;
    userActivityList: (request?: Request, response?: Response) => Promise<Response<any, Record<string, any>>>;
    socketDisconnect: (request?: Request, response?: Response) => Promise<Response<any, Record<string, any>>>;
}
