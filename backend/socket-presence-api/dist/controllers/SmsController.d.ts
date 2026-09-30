import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class SmsController extends BaseController {
    pushInboundSMS: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    notificationSend: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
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
    updateInboundSMSCountNew: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
    notificationStatus: (request: Request, response: Response) => Promise<Response<any, Record<string, any>>>;
}
