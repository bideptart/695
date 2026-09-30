import { NextFunction, Request, Response } from "express";
export declare const hasValidSecurityAlertBarrier: (req: Request) => boolean;
export declare const SecurityAlertBarrier: (req: Request, res: Response, next: NextFunction) => any;
