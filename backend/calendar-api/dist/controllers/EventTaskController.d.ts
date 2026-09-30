import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class EventTaskController extends BaseController {
    saveEventTask: (request: Request, response: Response) => Promise<any>;
    eventTaskList: (request: Request, response: Response) => Promise<any>;
    eventTaskSummary: (request: Request, response: Response) => Promise<any>;
    clientTaskCount: (request: Request, response: Response) => Promise<any>;
    eventTaskDetailById: (request: Request, response: Response) => Promise<any>;
    eventTaskRemove: (request: Request, response: Response) => Promise<any>;
    updateEventTaskStatus: (request: Request, response: Response) => Promise<any>;
    assignEventTaskMembers: (request: Request, response: Response) => Promise<any>;
    sendEventTaskReminder: (request: Request, response: Response) => Promise<any>;
    updateEventTaskReminderStatus: (request: Request, response: Response) => Promise<any>;
    removeEventTaskReminderLogs: (request: Request, response: Response) => Promise<any>;
    getMeetingAccess: (request: Request, response: Response) => Promise<any>;
    saveAccessToken: (request: Request, response: Response) => Promise<any>;
    getCalendarAccess: (request: Request, response: Response) => Promise<any>;
    getCalendarEventList: (request: Request, response: Response) => Promise<any>;
    calendarEventUpdateUserData: (request: Request, response: Response) => Promise<any>;
}
