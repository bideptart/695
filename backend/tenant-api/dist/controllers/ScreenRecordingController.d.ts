import { Request, Response } from "express";
import { BaseController } from "./BaseController";
/** Agent screen recordings: link one to a call after the browser uploaded it,
 *  and find the ones belonging to a page of call rows. */
export declare class ScreenRecordingController extends BaseController {
    private fail;
    save: (request: Request, response: Response) => Promise<any>;
    list: (request: Request, response: Response) => Promise<any>;
}
