import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class NotificationController extends BaseController {
    pushNotification: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    static pushNotificationFromEvent: (request: any) => Promise<void>;
    static pushNotificationFromEventLegacy: (request: any) => Promise<void>;
    static sendNotification(requestedData: any, userUuid: string | null, request?: any): Promise<any>;
}
