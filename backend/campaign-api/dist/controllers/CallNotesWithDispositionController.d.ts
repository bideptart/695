import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class CallNotesWithDispositionController extends BaseController {
    callNoteList: (request: Request, response: Response) => Promise<Response>;
    callNoteDispositionSave: (request: Request, response: Response) => Promise<Response>;
}
