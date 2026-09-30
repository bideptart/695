import { NextFunction, Request, Response } from "express";
declare const logger: (req: Request, res: Response, next: NextFunction) => void;
export default logger;
