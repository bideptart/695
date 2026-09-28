import { Response } from 'express';

export class HttpException extends Error {
    public status: number;
    public message: string;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
        this.message = message;
    }

    public static readonly showErrorMessage = async (status: number, message: any, res: Response) => {
        return res.status(status).json({ success: false, error: { message: message } });
    };
}
