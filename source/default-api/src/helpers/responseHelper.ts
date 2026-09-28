import API_RESPONSE from "@/responses/globalResponse";
import { Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";
import winston from "winston";

const logDir = path.join(__dirname, "../../logs");

if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
}

const ymdDate = new Date().toISOString().substring(0, 10);

const logger = winston.createLogger({
    level: "info",
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json(),
    ),
    transports: [
        new winston.transports.File({
            filename: path.join(logDir, `errors-${ymdDate}.log`),
            level: "error",
        }),
        new winston.transports.File({
            filename: path.join(logDir, `combined-${ymdDate}.log`),
        }),
    ],
});

const logErrorToFile = (req: Request, err: any, statusCode: number): void => {
    logger.error(err?.message || String(err), {
        endpoint: req.originalUrl || req.url,
        error: err?.stack || String(err),
        method: req.method,
        statusCode,
    });
};

export const catchErrors = (fn: Function) => {
    return function (req: Request, res: Response, next: NextFunction): any {
        Promise.resolve(fn(req, res, next)).catch((err) => {
            // Log the error for debugging purposes
            // console.error("Caught error:", err);

            // Extract file name and line number from the stack trace
            const stackLines = err.stack ? err.stack.split("\n") : [];
            const errorDetails =
                stackLines.length > 1
                    ? stackLines[1].trim()
                    : "No stack trace available";

            if (res.headersSent) {  return next(err); }

            // Handle different types of errors
            if (err instanceof Error) {

                const statusCode = Number((err as any)?.statusCode || (err as any)?.status || 422);
                logErrorToFile(req, err, statusCode);
                sendError(res, err.message ?? API_RESPONSE.FAILURE, (err as any)?.data ?? null, statusCode);
            } else if (typeof err === "string") {
                logErrorToFile(req, err, 422);
                sendError(res, err);
            } else {
                logErrorToFile(req, err, 422);
                sendError(res, "An unexpected error occurred.");
            }
        });
    };
};

// Helper function to send errors in the response
export const sendError = (res: Response, message: string, data: Object | Array<Object> | null = null, statusCode: number = 422): any => {
    if (res.headersSent) {  return };
    let _response: { success: boolean; message: string; data?: Object | Array<Object> | null } = { success: false, message };

    if (data) {
        _response["data"] = data;
    }

    return res.status(statusCode).json(_response);
}

export const sendSuccess = (res: Response, message: string = "Success", data: Object | Array<Object> | null = null, statusCode: number = 200): any => {
    if (res.headersSent) {  return };
    let _response: { success: boolean; data?: Object | Array<Object> | null | any } = { success: true, data: { message } };
    if (data) {
        if (!_response.data.result) {
            _response.data['result'] = {
                ...data
            }
        } else {
            _response["data"] = {
                ...data
            };
        }
    }

    return res.status(statusCode).json(_response);
}

export function methodNotAllowedHandler(req: Request, res: Response, next: NextFunction) {
    res.status(405).json({ message: "Method Not Allowed" });
}

export function routeNotFoundHandler(req: Request, res: Response) {
    res.status(404).json({ message: "Route Not Found" });
}

export function errorHandler(err: Error, req: Request, res: Response, next: NextFunction) {
    console.error("Internal Server Error:", err.message);
    res.status(500).json({ message: "Internal Server Error" });
}

/*
  Development Error Handler
*/
export const developmentErrors = (err: any, req: Request, res: Response, next: NextFunction) => {
    err.stack = err.stack || "";
    const errorDetails = {
        message: err.message,
        status: err.status || 500,
        stack: err.stack,
    };

    res.status(err.status || 500).json(errorDetails);
};

/*
  Production Error Handler
*/
export const productionErrors = (err: any, req: Request, res: Response, next: NextFunction) => {
    res.status(err.status || 500).json({
        error: "Internal Server Error",
    });
};

/*
  404 Not Found Handler
*/
export const notFound = (req: Request, res: Response, next: NextFunction) => {
    res.status(404).json({
        message: "Route not found",
    });
};
