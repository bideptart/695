import { Request, NextFunction, Response } from "express";

export const detectRequestSource = async (req: Request, res: Response, next: NextFunction): Promise<any> => {
    const origin = req.headers.origin;
    const referer = req.headers.referer;
    const host = req.headers.host;



    const requestOrigin = ['localhost', 'qa', 'ucaas'];

    for (let str of requestOrigin) {
        if (host) {
            if (host.includes(str)) {
                req.body.origin = str;
            }
        }
    }

    next();
};
