import { Response } from "express";
import BaseController from "../BaseControllerOld";
export default class CallController extends BaseController {
    list(req: any, res: Response): Promise<any>;
    callHistoryGraph(req: any, res: Response): Promise<any>;
    liveCallTodaySummary(req: any, res: Response): Promise<any>;
    xmlBasedCallLogs(req: any, res: Response): Promise<any>;
    updateContactDataInCallHistory(req: any, res: Response): Promise<any>;
}
