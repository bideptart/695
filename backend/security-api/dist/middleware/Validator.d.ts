import { NextFunction, Request, Response } from "express";
declare const Validator: (schema: any, property: string) => (req: Request, res: Response, next: NextFunction) => Promise<void>;
export default Validator;
