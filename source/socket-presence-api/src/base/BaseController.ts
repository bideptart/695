import { Response } from "express";
import { ResponseModel } from "./ResponseModel";

export class BaseController {
  public handleError(apiError: any, error: Error, response: Response) {
    // if (apiError?.status === undefined) {
    //   return response.status(apiError?.status).send(
    //     new ResponseModel({
    //       success: false,
    //       error: {
    //         message: error?.message ? error?.message : apiError.message,
    //       },
    //     })
    //   );
    // } else {
    //   return response.status(apiError?.status).send(
    //     new ResponseModel({
    //       success: false,
    //       error: {
    //         message: error?.message,
    //       },
    //     })
    //   );
    // }

    return response.status(apiError?.status || 422).send(
      new ResponseModel({
        success: false,
        error: {
          message: error?.message ? error?.message : apiError?.message,
        },
      })
    );
  }

  public isNull(val: any) {
    if (typeof val === "string") {
      val = val.trim();
    }
    if (
      val === undefined ||
      val === null ||
      typeof val === "undefined" ||
      val === "" ||
      val === "undefined" ||
      typeof val === undefined
    ) {
      return true;
    }
    return false;
  }
}
