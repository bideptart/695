import { Response } from "express";
import { ResponseModel } from "./ResponseModel";

export class BaseController {
    public handleError(apiError: any, error: Error, response: Response) {
        if (apiError?.status === undefined) {
            /* A plain Error has no status; answering with `status(undefined)`
               threw inside Express and the caller never got a reply at all. */
            return response.status(500).send(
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
