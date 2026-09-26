import { Request, Response, NextFunction } from "express";
import { Sequelize } from "sequelize";
declare global {
    namespace Express {
        interface Request {
            sequelizeInstance?: Sequelize;
        }
    }
}
export declare const DBMiddleware: (req: Request, res: Response, next: NextFunction) => Promise<void>;
