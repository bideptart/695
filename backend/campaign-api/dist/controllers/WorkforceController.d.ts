import { Request, Response } from "express";
export declare class WorkforceController {
    scheduleList: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    scheduleSave: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    schedulePublish: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    timeOffList: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    timeOffRequest: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    timeOffDecide: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
    coverage: (req: Request, res: Response) => Promise<Response<any, Record<string, any>>>;
}
export default WorkforceController;
