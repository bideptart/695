import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class MeetingController extends BaseController {
    meetingList: (request: Request, response: Response) => Promise<any>;
    static meetingInfo: (request: Request, response: Response) => Promise<any>;
    createMeeting: (request: Request, response: Response) => Promise<any>;
    updateMeeting: (request: Request, response: Response) => Promise<any>;
    deleteMeeting: (request: Request, response: Response) => Promise<any>;
    joinMeeting: (request: Request, response: Response) => Promise<any>;
}
