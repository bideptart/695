import { Response } from "express";

export default class BaseController {
  public sendError(
    res: Response,
    message: string,
    data: Object | Array<Object> | null = null,
    statusCode: number = 422
  ) {
    let _response: {
      success: boolean;
      message: string;
      data?: Object | Array<Object> | null;
    } = { success: false, message };

    if (data) {
      _response["data"] = data;
    }

    return res.status(statusCode).json(_response);
  }

  public sendSuccess(
    res: Response,
    message: string,
    data: Object | Array<Object> | null = null,
    statusCode: number = 200
  ) {
    let _response: {
      success: boolean;
      message: string;
      data?: Object | Array<Object> | null;
    } = { success: false, message };

    if (data) {
      _response["data"] = data;
    }

    return res.status(statusCode).json(_response);
  }
}
