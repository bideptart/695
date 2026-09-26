import { Response } from "express";
export declare class BaseController {
    handleError(apiError: any, error: Error, response: Response): void;
    isNull(val: any): boolean;
}
