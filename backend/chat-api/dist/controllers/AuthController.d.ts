import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class AuthController extends BaseController {
    serverVersion: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    testRoute: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    logout: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    checkVersion: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    guestLogin: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
}
