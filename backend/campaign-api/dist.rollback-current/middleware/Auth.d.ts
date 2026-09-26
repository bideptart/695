import { IUser } from "@/RequestWithUser";
import { NextFunction, Request, Response } from "express";
declare global {
    namespace Express {
        interface Request {
            user?: IUser;
        }
    }
}
export declare const Auth: (req: Request, res: Response, next: NextFunction) => Promise<Response | void>;
