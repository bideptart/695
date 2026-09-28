import { Request, Response } from "express";
import BaseController from "../BaseController";
import { IRequest, IAuth } from "../../interfaces/IRequest";
import User from "@/models/User";
import DIDNumber from "@/models/DIDNumber";
import { ContactApiService } from "@/services/ContactApiService";
import { IAddContactRequest } from "@/interfaces/IContact";
import Webhook from "@/models/WebhookModel";
import { SmsController } from "../SmsController";
import CommonHelper from "@/helpers/CommonHelper";
import Company from "@/models/Company";
const dotenv = require("dotenv");

dotenv.config();

export default class ZapierController extends BaseController {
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


  static async checkAuth(api_key: string) {
    try {
      if (!api_key) {
        return { status: 422, success: false, message: "Please provide api key!" };
      }
      const checkUserExist = await User.findOne({ where: { uuid: api_key } });

      if (!checkUserExist) { return { status: 422, success: false, message: 'Invalid API key. Please provide a valid one.' } }
      return { status: 200, success: true, message: 'User Authorized' };
    } catch (error: any) {
      return { status: 422, success: false, message: error?.message };
    }
  }

  public async checkUserAuthorization(req: IRequest, res: Response) {
    try {
      let api_key: any = req.query.api_key;
      let response = await ZapierController.checkAuth(api_key);
      return res.status((response.status ?? 500)).send(response);
    } catch (error: any) {
      return super.sendError(res, error.message || "Something went wrong");
    }
  }

  public async getUserDidNumbers(req: IRequest, res: Response) {
    try {
      if (!req.query.api_key) {
        return res.status(422).json({ success: false, message: "Please provide api key!" });
      }
      let api_key: any = req?.query?.api_key;
      const checkUserExist = await User.findOne({ where: { uuid: api_key } });
      if (!checkUserExist) { return res.status(422).json({ success: false, message: "You have entered invalid api key. Please enter valid api key" }); }

      const getDidNumbers: any = await DIDNumber.findAll({ where: { user_uuid: api_key }, attributes: ['uuid', 'did_number'] });

      if (getDidNumbers?.length) {
        getDidNumbers.map({
          uuid: getDidNumbers.did_number,
          did_number: getDidNumbers.did_number
        });
        return res.status(200).send([...getDidNumbers]);
      } else {
        return res.status(200).send({ success: true, message: 'DID number not found!' });
      }
    } catch (error: any) {
      return super.sendError(res, error.message || "Something went wrong");
    }
  }

  public async createContact(req: any, res: Response) {
    try {
      await Webhook.create({ response: JSON.stringify(req.query) });
      let api_key: any = req.query.api_key;
      let response = await ZapierController.checkAuth(api_key);
      if (response?.success === false) { return res.status(422).send(response); }
      const getUserInfo = await User.findOne({ where: { uuid: api_key }, attributes: { exclude: ["id", "password"] } });
      req.query.phone = await CommonHelper.sanitizePhoneNumber(req.query.phone, false);
      req.body = req.query;
      req.auth = getUserInfo;
      if (req?.body?.api_key) { delete req.body.api_key } // Deleting in case if the hit came from zapier webhook
      const getCompany = await Company.findOne({ where: { uuid: getUserInfo?.company_uuid }, attributes: ['db_name'] });
      const domain = getCompany?.db_name.replace("mcm_", "").concat(process.env.DOMAIN_SUFFIX ?? "").replace("@", ".");
      req.auth.domain = domain;
      const contactApiResponse = await ContactApiService.callContactApi(
        "contact/add",
        "POST",
        req.body, // Data if it's a POST request
        req.auth,
      );

      return res.status(200).json(contactApiResponse.data);
    } catch (error: any) {
      return super.sendError(res, error.message || "Something went wrong");
    }
  }
  public async validateContact(req: any, res: Response) {


    return res.status(200).json([{
      name: "heena",
      lastname: "verma",
      email: "heena@gmail.com",
      phone: "+91987543210"
    }]);
  }

  public async sendSms(req: any, res: Response) {
    try {
      await Webhook.create({ response: JSON.stringify(req.query) });
      let api_key: any = req.query.api_key;
      let response = await ZapierController.checkAuth(api_key);
      if (response?.success === false) { return res.status(422).send(response); }
      const getUserInfo = await User.findOne({ where: { uuid: api_key }, attributes: { exclude: ["id", "password"] } });
      let smsController = new SmsController();
      req.auth = getUserInfo;
      req.query.from = await CommonHelper.sanitizePhoneNumber(req.query.from, false);
      req.query.to = await CommonHelper.sanitizePhoneNumber(req.query.to, false);
      req.body = req?.query;
      await smsController.sendSms(req, res);
    } catch (error: any) {
      return super.sendError(res, error.message || "Something went wrong");
    }
  }
}
