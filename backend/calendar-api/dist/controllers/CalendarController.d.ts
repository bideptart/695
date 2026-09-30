import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class CalendarController extends BaseController {
    serverVersion: (request: Request, response: Response) => Promise<any>;
    AuthCalendarConnect: (request: Request, response: Response) => Promise<any>;
    CalenderAccessToken: (request: Request, response: Response) => Promise<any>;
    calendarEventList: (request: Request, response: Response) => Promise<any>;
    calendarEventCreate: (request: Request, response: Response) => Promise<any>;
    calendarEventUpdate: (request: Request, response: Response) => Promise<any>;
    calendarEventDelete: (request: Request, response: Response) => Promise<any>;
    calendarDisconnect: (request: Request, response: Response) => Promise<any>;
    calendarEventCreatePipedrive: (request: Request, response: Response) => Promise<any>;
    calendarEventUpdatePipedrive: (request: Request, response: Response) => Promise<any>;
    calendarEventGetPipedrive: (request: Request, response: Response) => Promise<any>;
    calendarEventDeletePipedrive: (request: Request, response: Response) => Promise<any>;
}
