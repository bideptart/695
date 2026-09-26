import { Request, Response, NextFunction } from "express";
interface IPaginate<T> {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    rows: T[];
}
export declare const catchErrors: (fn: Function) => (req: Request, res: Response, next: NextFunction) => void;
export declare const sendError: (res: Response, message: string, data?: Object | Array<Object> | null, statusCode?: number) => Response<any, Record<string, any>>;
export declare const sendSuccess: (res: Response, message: string, data?: Object | Array<Object> | null, statusCode?: number) => Response<any, Record<string, any>>;
export declare function methodNotAllowedHandler(req: Request, res: Response, next: NextFunction): void;
export declare function routeNotFoundHandler(req: Request, res: Response): void;
export declare function errorHandler(err: Error, req: Request, res: Response, next: NextFunction): void;
export declare const developmentErrors: (err: any, req: Request, res: Response, next: NextFunction) => void;
export declare const productionErrors: (err: any, req: Request, res: Response, next: NextFunction) => void;
export declare const notFound: (req: Request, res: Response, next: NextFunction) => void;
export declare const paginate: <T>(req: Request, data: {
    count: number;
    rows: T[];
}) => Promise<IPaginate<T>>;
export {};
