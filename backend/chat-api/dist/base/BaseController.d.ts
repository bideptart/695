import { Response } from "express";
type ControllerError = Error & {
    status?: number;
    HttpStatusCode?: number;
};
export declare class BaseController {
    handleError(apiError: any, error: Error, response: Response): Response<any, Record<string, any>>;
    protected normalizeError(error: unknown): ControllerError;
    protected handleUnknownError(apiError: any, error: unknown, response: Response): Response<any, Record<string, any>>;
    isNull(val: any): boolean;
}
export {};
