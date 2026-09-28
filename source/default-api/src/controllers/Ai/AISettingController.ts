import { Request, Response } from "express";
import BaseController from "../BaseController";
import { Transaction } from "sequelize";
import { sequelize } from "../../config/database";
import { IRequest, IAuth } from "../../interfaces/IRequest";
import AISettings from "@/models/AISettingsModel";
const dotenv = require("dotenv");

dotenv.config();

export default class AISettingController extends BaseController {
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


  public async aiSetting(req: IRequest, response: Response) {
    const userData = req.auth as IAuth;

    const { type, name, agentId } = req.body;


    let customerTxn: Transaction = await sequelize.transaction();

    try {
      const existing = await AISettings.findOne({ where: { type: type, name: name, company_uuid: userData?.company_uuid }, transaction: customerTxn });

      if (existing) {
        await AISettings.update({ agentId: agentId, name: name, type: type }, { where: { type: type, name: name, company_uuid: userData?.company_uuid }, transaction: customerTxn });
      } else {
        await AISettings.create({ agentId: agentId, name: name, type: type, created_by_uuid: userData?.uuid, company_uuid: userData?.company_uuid }, { transaction: customerTxn });
      }

      await customerTxn.commit();
      return response.status(200).json({ status: true, message: 'AI setting saved successfull' });
    } catch (err) {
      await customerTxn.rollback();
      console.error("AI setting Transaction failed:", err);
      return super.sendError(response, `Failed to save AI setting due to a server error. Please try again.`);
    }

  }

  public async aiSettingList(req: IRequest, response: Response) {
    const userData = req.auth as IAuth;

    try {
      
      const getList = await AISettings.findAll({
        where: { company_uuid: userData?.company_uuid },
        attributes: [ "company_uuid","agentId","name","type"],
        order: [["created_at", "ASC"]],
      });

      return response.status(200).json({
        status: true,
        message: "AI settings fetched successfully.",
        data: getList,
      });

    } catch (err) {
      console.error("AI setting list fetch failed:", err);

      return super.sendError(
        response,
        "Failed to retrieve AI setting data due to a server error. Please try again later."
      );
    }
  }
}
