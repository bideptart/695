import { Response } from "express";
export declare class BaseController {
    handleError(apiError: any, error: Error, response: Response): Response<any, Record<string, any>>;
    isNull(val: any): boolean;
}
