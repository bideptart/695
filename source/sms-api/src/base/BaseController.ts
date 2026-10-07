import { Response } from "express";
import { ResponseModel } from "./ResponseModel";

export class BaseController {
    public handleError(apiError: any, error: Error, response: Response) {
        // Extract file and line number from stack trace
        const stackLine = error?.stack?.split('\n')[1]?.trim() || '';
        // Example: "at MyService.myFunction (/path/to/file.ts:45:13)"
        const fileMatch = stackLine.match(/\(([^)]+)\)/);
        const location = fileMatch ? fileMatch[1] : 'unknown location';

        // Build error message
        const message = error?.message || apiError?.message || 'Unexpected error occurred';

        // Use correct status code fallback
        const statusCode = apiError?.status ?? 500;

        console.error(`❌ Error: ${message} at ${location}`);

        return response.status(statusCode).send(
            new ResponseModel({
                success: false,
                error: {
                    /* MCM_FAX_LOG_V1: where in the code it happened is in this service's
                       own log line above; it is not sent to whoever is calling. */
                    message,
                },
            }),
        );
    }

    public isNull(val: any) {
        if (typeof val === "string") {
            val = val.trim();
        }
        if (val === undefined || val === null || typeof val === "undefined" || val === "" || val === "undefined" || typeof val === undefined) {
            return true;
        }
        return false;
    }
}
