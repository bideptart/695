import { Request, Response } from "express";
import { ResponseModel } from "@/base/ResponseModel";
import { BaseController } from "@/base/BaseController";
import { MainApiService, MainApiError } from "@/services/MainApiService";
import { INotificationRequest } from "@/interfaces/INotificationRequest";
import { MeetApiError, MeetService } from "@/services/VideoApiService";
import secret from "@/config/secret";
import { ChatModel } from "@/models/ChatModel";
import CommonHelper from "@/helpers/CommonHelper";
import {
  NotificationApiError,
  NotificationApiService,
} from "@/services/NotificationApiService";
import { HttpException } from "@/exceptions/HttpException";

export class NotificationController extends BaseController {
  public pushNotification = async (request: Request, response: Response) => {
    try {
      const token = request.headers.authorization;
      const meetApiResponse: any = await MeetService.callMeetApi(
        "meeting/info",
        "POST",
        request.body, // Data if it's a POST request
      );
      const meetingInitiator: any = {};
      if (meetApiResponse.data) {
        let requestData: INotificationRequest = {
          ...request.body,
          source: "CONNECT",
          meetingId: meetApiResponse.data?.data.result.meetingId,
          meetingTitle: meetApiResponse?.data?.data.result?.name,
          callerId: `${meetingInitiator.first_name || ""} ${meetingInitiator.last_name || ""}`,
        };
//         console.log(requestData, "requestData");

        const mainApiResponse = await MainApiService.callMainApi(
          "notification/push",
          "POST",
          token,
          requestData, // Data if it's a POST request
        );

        return response.status(200).json(mainApiResponse.data);
      }
    } catch (error) {
      if (error instanceof MainApiError || error instanceof MeetApiError) {
        return response.status(error.statusCode).send(
          new ResponseModel({
            success: false,
            error: {
              message: error?.message,
            },
          }),
        );
      } else {
        return response.status(500).send(
          new ResponseModel({
            success: false,
            error: {
              message: `Internal server error: ${error?.message}`,
            },
          }),
        );
      }
    }
  };

  public static pushNotificationFromEvent = async (request: any) => {
    try {
      const token = `Bearer ${secret.PRIVATE_CALL_SECRET}`;
      const chatObj = await ChatModel.findOne({
        chatId: request?.meetingId,
      }).lean();

      if (chatObj) {
        if (request.pushType === "voip") {
          const { pushType, ...payload } = request;

          if (chatObj?.meetMetadata?.onCall) {
            const starterUser = chatObj.users.find(
              (u) => u.uuid === chatObj.meetMetadata.startedBy,
            );
            const starterName = starterUser ? starterUser.name : null;

            let requestData: INotificationRequest = {
              ...payload,
              source: "CONNECT",
              meetingId: request?.meetingId,
              meetingTitle: chatObj?.name || "",
              callerId: starterName,
            };

            const mainApiResponse = await MainApiService.callMainApi(
              "notification/push",
              "POST",
              token,
              requestData, // Data if it's a POST request
            );
          }
        }

        if (request.pushType === "normal") {
          const { meetingId, pushType, data, ...payload } = request;

          const messageObj = data;
          let messageText = await CommonHelper.getMessageText(messageObj);

          const starterUser = chatObj.users.find(
            (u) => u.uuid === messageObj.senderId,
          );
          let starterName = starterUser ? starterUser.name : null;

          if (chatObj?.isGroupChat) {
            messageText = `${starterName}: ${messageText}`;
            starterName = chatObj?.name;
          }

          let requestData: INotificationRequest = {
            ...payload,
            source: "CONNECT",
            chatId: meetingId,
            title: starterName,
            body: messageText,
          };

          const mainApiResponse = await MainApiService.callMainApi(
            "notification/normal/push",
            "POST",
            token,
            requestData, // Data if it's a POST request
          );
//           console.log(
//             "🚀 ~ NotificationController ~ mainApiResponse:",
//             mainApiResponse,
//           );
        }
      }
    } catch (error) {
      if (error instanceof MainApiError || error instanceof MeetApiError) {
//         console.log(
//           "NotificationController ~  error?.message:",
//           error?.message,
//         );
      } else {
//         console.log("NotificationController ~ error?.message:", error?.message);
      }
    }
  };

  public static pushNotificationFromEventLegacy = async (request: any) => {
    try {
      const token = `Bearer ${secret.PRIVATE_CALL_SECRET}`;
      const meetApiResponse: any = await MeetService.callMeetApi(
        "meeting/info",
        "POST",
        request, // Data if it's a POST request
      );
      const meetingInitiator: any = {};
      if (meetApiResponse.data) {
        let requestData: INotificationRequest = {
          ...request.body,
          source: "CONNECT",
          meetingId: meetApiResponse.data?.data.result.meetingId,
          meetingTitle: meetApiResponse?.data?.data.result?.name,
          callerId: `${meetingInitiator.first_name || ""} ${meetingInitiator.last_name || ""}`,
        };
//         console.log(requestData, "requestData");

        const mainApiResponse = await MainApiService.callMainApi(
          "notification/push",
          "POST",
          token,
          requestData, // Data if it's a POST request
        );
//         console.log(
//           "NotificationController ~ mainApiResponse:",
//           mainApiResponse.data,
//         );
      }
    } catch (error) {
      if (error instanceof MainApiError || error instanceof MeetApiError) {
//         console.log(
//           "NotificationController ~  error?.message:",
//           error?.message,
//         );
      } else {
//         console.log("NotificationController ~ error?.message:", error?.message);
      }
    }
  };

  public static async sendNotification(
    requestedData: any,
    userUuid: string | null,
    request: any = null,
  ): Promise<any> {
    try {
      let user = null;
      if (userUuid != null) {
        // user = await UserRepository.getUserDataForNotification(userUuid);
      } else {
        user = { settings: { notification_settings: {} } };
      }

      const settings = user.settings || {};
      settings.notification_settings = settings.notification_settings || {};

      if (!user?.settings?.notification_settings[requestedData.type]) {
        settings.notification_settings[requestedData.type] = {
          email: requestedData?.email_notification ? true : false,
          socket: requestedData?.socket_notification ? true : false,
          sms: requestedData?.sms_notification ? true : false,
          push: requestedData?.push_notification ? true : false,
        };
      }

      user.settings = settings;

      const notificationPayload = {
        type: requestedData?.type,
        email_notification: {
          service_type: "SENDGRID",
          data: {
            to: userUuid != null ? user?.email : request?.email,
            subject: requestedData?.email_notification?.subject,
            body: requestedData?.email_notification?.body,
            template: requestedData?.email_notification?.template,
            data: requestedData?.email_notification?.data,
          },
        },
        socket_notification: {
          service_type: "SOCKET",
          data: requestedData?.socket_notification?.data,
        },
        sms_notification: {
          service_type: "TELNYX",
          data: {
            to: userUuid != null ? user?.phone : request?.phone,
            body: requestedData?.sms_notification?.data?.body,
          },
        },
        device_notification: {
          service_type: "FIREBASE",
          data: userUuid != null ? user : null,
        },
      };

      const finalNotificationPayload = {
        notification_payload: notificationPayload,
        notification_settings: user?.settings?.notification_settings,
      };
      const notificationApiResponse =
        await NotificationApiService.callNotificationApi(
          "notification/send",
          "POST",
          finalNotificationPayload, // Data if it's a POST request
          user,
        );

      const notificationResponse = notificationApiResponse?.data?.data?.result;
      return notificationResponse;
    } catch (error) {
      if (error instanceof NotificationApiError) {
        throw new HttpException(422, `${error?.message}`);
      } else {
        throw new HttpException(
          422,
          `Internal server error: ${error?.message}`,
        );
      }
    }
  }
}
