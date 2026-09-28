import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IRequest, IAuth } from "../../interfaces/IRequest";
import axios, { AxiosResponse } from "axios";
import API_RESPONSE from "@/responses/globalResponse";
const dotenv = require("dotenv");

dotenv.config();

export default class DncController extends BaseController {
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

  public async getDncComplaints(req: IRequest, res: Response): Promise<any> {
    try {

      const response: AxiosResponse<any> = await axios.get(`${process.env.DNC_URL}dnc-complaints?api_key=${process.env.DNC_API_KEY}`, {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
 
      return super.sendSuccess(
        res,
        API_RESPONSE.SUCCESS,
        response.data.data
      );
    } catch (error: any) {
      if (error?.response?.status) {
        throw new Error(`${error?.response?.data?.error}`);
      }
      throw new Error(error?.message);
    }
  }
}


