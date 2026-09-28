import { Response } from "express";
import BaseController from "../BaseControllerOld";
import { GlobalRequest } from "@/globalRequest";
import { CallListRepository } from "@/repositories/CallListRepository";
import { ResponseModel } from "../ResponseModel";
import { GraphCallHistory } from "@/interfaces/CallListRequest";

interface RequestCallHistory {
  uuid: string;
  limit?: number;
  page?: number;
  search?: string | null;
  type?: string | null;
  order_by?: string;
  order_dir?: "ASC" | "DESC";
}

export default class CallController extends BaseController {

  //admin panel call history
  public async list(req: any, res: Response): Promise<any> {
    try {
      const globalReq = req as GlobalRequest;
      const tenantDbName = globalReq.tenantDbName;
      const callListRequest: RequestCallHistory = req.body;
      const { uuid } = req.params
      const result = await CallListRepository.callHistorylist(tenantDbName, { ...callListRequest, uuid })

      return res.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: 'Success', result },
        }),
      );
    } catch (error) {
      console.error("Error fetching userssssssssssssssssss:", error);
      res.status(500).json({ message: `${error}` });
    }
  }

  public async callHistoryGraph(req: any, res: Response): Promise<any> {
    try {
      const globalReq = req as GlobalRequest;
      const tenantDbName = globalReq.tenantDbName;
      const callListRequest = req.body;

      const result = await CallListRepository.callHistoryGraph(tenantDbName, callListRequest)

      return res.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: 'Success', result },
        }),
      );
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  }

  public async liveCallTodaySummary(req: any, res: Response): Promise<any> {
    try {
      const { tenantDbName, timezone } = req.body || {};

      if (!tenantDbName) {
        return res.status(400).json({ message: "tenantDbName is required" });
      }

      const result = await CallListRepository.liveCallTodaySummary(
        tenantDbName,
        { timezone },
      );

      return res.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Success", result },
        }),
      );
    } catch (error: any) {
      console.error("Error fetching live call today summary:", error);
      return res.status(error?.status || 500).json({
        message: error?.message || "Failed to fetch live call today summary",
      });
    }
  }

  public async xmlBasedCallLogs(req: any, res: Response): Promise<any> {
    try {
      const globalReq = req as GlobalRequest;
      const tenantDbName = globalReq.tenantDbName;
      const xmlCallLogRequest = req.body;

      const result = await CallListRepository.xmlBasedCallLogs(tenantDbName, xmlCallLogRequest)

      return res.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: 'Success', result },
        }),
      );
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  }

  public async updateContactDataInCallHistory(req: any, res: Response): Promise<any> {
    try {
      const globalReq = req as GlobalRequest;
      const tenantDbName = globalReq.tenantDbName;
      const xmlCallLogRequest = req.body;

      const result = await CallListRepository.updateContactDataInCallHistory(tenantDbName, xmlCallLogRequest)

      return res.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: 'Success', result },
        }),
      );
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  }

}
