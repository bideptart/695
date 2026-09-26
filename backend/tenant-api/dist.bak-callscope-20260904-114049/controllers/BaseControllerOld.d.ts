import { Response } from "express";
export default class BaseController {
    sendError(res: Response, message: string, data?: Object | Array<Object> | null, statusCode?: number): Response<any, Record<string, any>>;
    sendSuccess(res: Response, message: string, data?: Object | Array<Object> | null, statusCode?: number): Response<any, Record<string, any>>;
}
