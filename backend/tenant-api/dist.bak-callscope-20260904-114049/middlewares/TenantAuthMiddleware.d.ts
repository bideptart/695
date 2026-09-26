import express, { NextFunction, Response } from "express";
export declare const TenantAuthMiddleware: (req: express.Request, res: Response, next: NextFunction) => Promise<any>;
