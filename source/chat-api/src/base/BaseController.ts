import { Response } from "express";
import { ResponseModel } from "./ResponseModel";

type ControllerError = Error & {
    status?: number;
    HttpStatusCode?: number;
};

export class BaseController {
    public handleError(apiError: any, error: Error, response: Response) {
        if (apiError?.status === undefined) {
            return response.status(apiError.status).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: error?.message ? error?.message : apiError.message,
                    },
                }),
            );
        } else {
            return response.status(apiError?.status).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: error?.message,
                    },
                }),
            );
        }
    }

    protected normalizeError(error: unknown): ControllerError {
        if (error instanceof Error) {
            return error as ControllerError;
        }

        if (typeof error === "object" && error !== null) {
            const errorObject = error as {
                message?: unknown;
                status?: unknown;
                HttpStatusCode?: unknown;
            };
            const normalizedError = new Error(
                typeof errorObject.message === "string" && errorObject.message.trim() !== ""
                    ? errorObject.message
                    : "Unknown error",
            ) as ControllerError;

            if (typeof errorObject.status === "number") {
                normalizedError.status = errorObject.status;
            }

            if (typeof errorObject.HttpStatusCode === "number") {
                normalizedError.HttpStatusCode = errorObject.HttpStatusCode;
                normalizedError.status ??= errorObject.HttpStatusCode;
            }

            return normalizedError;
        }

        return new Error(typeof error === "string" ? error : "Unknown error") as ControllerError;
    }

    protected handleUnknownError(apiError: any, error: unknown, response: Response) {
        const normalizedError = this.normalizeError(error);

        if (!this.isNull(normalizedError.status)) {
            return this.handleError(normalizedError, normalizedError, response);
        }

        return this.handleError(apiError, normalizedError, response);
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
