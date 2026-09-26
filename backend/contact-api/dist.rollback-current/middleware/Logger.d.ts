import { ErrorRequestHandler, NextFunction, Request, Response } from "express";
declare const logger: (req: Request, res: Response, next: NextFunction) => void;
export declare const bodyParserErrorLogger: ErrorRequestHandler;
export default logger;
