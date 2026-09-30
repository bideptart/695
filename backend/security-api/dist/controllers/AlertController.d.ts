import { Request, Response } from "express";
export declare class AlertController {
    health: (_request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    ingest: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    actionCheck: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    actionEvaluate: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    guardEvaluate: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    list: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    detail: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    rules: (_request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    recipients: (_request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    saveRules: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    saveRecipients: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    acknowledge: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    resolve: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    releaseBlock: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
}
