export declare class HttpException extends Error {
    status: number;
    errors?: unknown;
    constructor(status: number, message: string, errors?: unknown);
}
