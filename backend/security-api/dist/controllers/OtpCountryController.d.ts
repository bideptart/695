import { Request, Response } from "express";
export declare class OtpCountryController {
    bootstrap: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    list: (_request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    save: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    check: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
}
