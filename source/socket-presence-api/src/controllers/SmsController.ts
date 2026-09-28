import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { SmsRepository } from "@/repositories/SmsRepository";
import { AuthRepository } from "@/repositories/AuthRepository";
import { NotificationRepository } from "@/repositories/NotificationRepository";

export class SmsController extends BaseController {
  public pushInboundSMS = async (request: Request, response: Response) => {
    try {
      const requestedData = request.body;
      const sms = await SmsRepository.pushInboundSMS(requestedData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            ...sms,
          },
        })
      );
    } catch (error) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  public notificationSend = async (request: Request, response: Response) => {
    try {
      const requestedData = request.body;
      const sms = await SmsRepository.notificationSend(requestedData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            ...sms,
          },
        })
      );
    } catch (error) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  /**
    public pushVoicemailNotification = async (request: Request, response: Response) => {
        try {
            const requestedData = request.body;
            const sms = await SmsRepository.pushVoicemailNotification(requestedData);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        ...sms,
                    },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };
    */

  public updateInboundSMSCountNew = async (
    request: Request,
    response: Response
  ) => {
    try {
      const requestedData = request.body;
      const sms = await AuthRepository.updateInboundSMSCountNew(requestedData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            ...sms,
          },
        })
      );
    } catch (error) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };

  // public notificationSettingUpdate = async (request: Request, response: Response) => {
  //     try {
  //         const requestedData = request.body;
  //         const sms = await NotificationRepository.notificationSettingUpdate(requestedData);

  //         return response.status(200).send(
  //             new ResponseModel({
  //                 success: true,
  //                 data: {
  //                     ...sms,
  //                 },
  //             }),
  //         );
  //     } catch (error) {
  //         if (!super.isNull(error.status)) {
  //             super.handleError(error, error, response);
  //         } else {
  //             super.handleError(ApiErrors.ServerError, error, response);
  //         }
  //     }
  // };

  public notificationStatus = async (request: Request, response: Response) => {
    try {
      const requestedData = request.body;

      const notificationStatus =
        await NotificationRepository.notificationStatus(requestedData);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            ...notificationStatus,
          },
        })
      );
    } catch (error) {
      if (!super.isNull(error.status)) {
        super.handleError(error, error, response);
      } else {
        super.handleError(ApiErrors.ServerError, error, response);
      }
    }
  };
}
