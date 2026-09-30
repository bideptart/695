import { Response } from 'express';
export declare class HttpException extends Error {
    status: number;
    message: string;
    constructor(status: number, message: string);
    static readonly showErrorMessage: (status: number, message: any, res: Response) => Promise<Response<any, Record<string, any>>>;
}
