import { Request, Response, NextFunction } from "express";
declare const Logger: (req: Request, res: Response, next: NextFunction) => void;
export default Logger;
