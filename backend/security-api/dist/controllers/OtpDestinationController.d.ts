import { Request, Response } from "express";
export declare class OtpDestinationController {
    validate: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
}
