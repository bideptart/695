import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class NotificationController extends BaseController {
    serverVersion: (request: Request, response: Response) => Promise<any>;
    sendEmail: (request: Request, response: Response) => Promise<any>;
    pushNotification: (request: Request, response: Response) => Promise<any>;
    normalPushNotification: (request: Request, response: Response) => Promise<any>;
    notificationSend: (request: Request, response: Response) => Promise<any>;
}
