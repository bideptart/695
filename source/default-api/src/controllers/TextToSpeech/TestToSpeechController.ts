import { Request, Response } from "express";
import { sendSuccess } from "../../helpers/responseHelper";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";

export default class AuthController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }

  public async verifySocketToken(request: IRequest, response: Response) {
    try {
      const req = request as IRequest;

      const user = req.auth;

      return super.sendSuccess(response, "Success", {
        message: "User.",
        user: user,
      });
    } catch (error: any) {
      if (!error?.HttpStatusCode) {
        return super.sendError(response, error.message);
      } else {
        return super.sendError(response, "Unexpected error occured");
      }
    }
  }
}
