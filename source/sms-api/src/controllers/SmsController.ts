import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { SmsRepository } from "@/repositories/SmsRepository";
import { SmsTemplateRepository } from "@/repositories/SmsTemplateRepository";
import {
  IDeleteSmsRequest,
  IOverviewStatsRequest,
  ISmsNotificationRequest,
  ISmsOmniRequest,
  ISmsRequest,
} from "@/interfaces/ISmsRequest";
import { RequestWithUser } from "@/RequestWithUser";

export class SmsController extends BaseController {
  public serverVersion = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      return response.status(200).send(`App version: ${process.version}`);
    } catch (error: any) {
      if (!super.isNull(error.HttpStatusCode)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.Unexpected, error, response);
      }
    }
  };

  public sendSmsByDidww = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: ISmsRequest = request.body;
      const result = await SmsRepository.sendSmsByDidww(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsCompanyList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.smsCompanyList(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public sendSmsByTelnyx = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: ISmsRequest = request.body;
      const result = await SmsRepository.sendSmsByTelnyx(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public sendOTP = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: ISmsRequest = request.body;
      const result = await SmsRepository.sendOTP(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public verifyOTP = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: ISmsRequest = request.body;
      const result = await SmsRepository.verifyOTP(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public sendSmsByOmni = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: ISmsOmniRequest = request.body;
      const result = await SmsRepository.sendSmsByOmni(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public sendSmsNotificationDidww = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData: ISmsNotificationRequest = request.body;
      const result = await SmsRepository.sendSmsNotificationDidww(requestData);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public sendSmsNotificationTelnyx = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const requestData: ISmsNotificationRequest = request.body;
      const result = await SmsRepository.sendSmsNotificationTelnyx(requestData);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public didSmsList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.didSmsList(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public didOmniSmsList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.didOmniSmsList(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.smsList(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public smsListForAdmin = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.smsListForAdmin(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public smsListForAdminLatest = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      // const result = await SmsRepository.smsListForAdminLatest(requestData, req?.user);
      const result = await SmsRepository.smsListForAdmin(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
  public smsOmniList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.smsOmniList(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public deleteSmsHistory = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: IDeleteSmsRequest = request.body;
      const result = await SmsRepository.deleteSmsHistory(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "SMS history deleted successfully",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public overviewStats = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: IOverviewStatsRequest = request.body;
      const result = await SmsRepository.overviewStats(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsLogs = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.smsLogs(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsGraph = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.smsGraph(req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public integrateSocialMediaChannel = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.integrateSocialMediaChannel(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public omniChannelList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.omniChannelList(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getInboundSmsByDidww = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.getInboundSmsByDidww(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getInboundSmsByTelnyx = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.getInboundSmsByTelnyx(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public getOmniInboundSms = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.getOmniInboundSms(
        requestData,
        req?.user,
      );
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public reportSummarySMS = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.reportSummarySMS(requestData);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsWebhook = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.smsWebhook(requestData, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public checkGoodAndBadWord = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const requestData: any = request.body;
      const result = await SmsRepository.checkGoodAndBadWord(requestData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  /* SMS templates. Every rule about names, length and placeholders lives in
     SmsTemplateRepository, so the same rules apply whichever way a template
     is created. */
  public smsTemplateList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await SmsTemplateRepository.list(request.body, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Success", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsTemplateGet = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await SmsTemplateRepository.get(request.body, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Success", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsTemplateCreate = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await SmsTemplateRepository.create(request.body, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Success", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsTemplateUpdate = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await SmsTemplateRepository.update(request.body, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Success", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public smsTemplateDelete = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const result = await SmsTemplateRepository.remove(request.body, req?.user);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Success", result },
        }),
      );
    } catch (error: any) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };


}
