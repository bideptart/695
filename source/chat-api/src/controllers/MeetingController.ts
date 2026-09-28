import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { MeetApiError, MeetService } from "@/services/VideoApiService";
import { RequestWithUser } from "@/RequestWithUser";
import { ChatRepository } from "@/repositories/ChatRepository";
import CommonHelper from "@/helpers/CommonHelper";

export class MeetingController extends BaseController {
  public meetingList = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const getUser = req?.user;
      const requestedData: any = request.body;

      const meetApiResponse = await MeetService.callMeetApi(
        "meeting/list",
        "POST",
        requestedData, // Data if it's a POST request
        getUser,
      );

      return response.status(200).json(meetApiResponse.data);
    } catch (error) {
      if (error instanceof MeetApiError) {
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

  public static meetingInfo = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const getUser = req?.user;
      const requestedData: any = request.body;

      const meetApiResponse = await MeetService.callMeetApi(
        "meeting/info",
        "POST",
        requestedData, // Data if it's a POST request
        getUser,
      );

      return response.status(200).json(meetApiResponse.data);
    } catch (error) {
      if (error instanceof MeetApiError) {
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

  public createMeeting = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const getUser = req?.user;
      const requestedData: any = request.body;

      const meetApiResponse = await MeetService.callMeetApi(
        "meeting/create",
        "POST",
        requestedData, // Data if it's a POST request
        getUser,
      );

      // const responseData = meetApiResponse.data;

      // if (responseData?.success) {
      //     const meetingId = responseData?.data?.result?.meetingId;

      //     if (meetingId) {
      //         const user_uuid = requestedData.members.map(m => m.user_uuid).concat(getUser.uuid);

      //         const userSession = await UserSessionModel.find({
      //             userUuid: { $in: user_uuid }
      //         });

      //         const uuidToUserMap = {};
      //         userSession.forEach(u => {
      //             uuidToUserMap[u.userUuid] = u;
      //         });

      //         const memberUsers = await Promise.all(
      //             requestedData.members.map(async (m) => {
      //                 const dbUser = uuidToUserMap[m.user_uuid];

      //                 return {
      //                     uuid: m.user_uuid,
      //                     email: m.email,
      //                     name: m.name,
      //                     agencyName: "",
      //                     agencyId: "",
      //                     requestedBy: "",
      //                     extension: dbUser?.extension || "",
      //                     unreadMsg: 0,
      //                     callStatus: "idle",
      //                     _id: dbUser?._id
      //                 };
      //             })
      //         );

      //         const currentUser = userSession
      //             .filter(u => u.userUuid === getUser.uuid)
      //             .map(u => ({
      //                 uuid: u.userUuid,
      //                 email: u.email,
      //                 name: u.fullName,
      //                 agencyName: "",
      //                 agencyId: "",
      //                 requestedBy: "",
      //                 extension: u.extension,
      //                 unreadMsg: 0,
      //                 callStatus: "idle",
      //                 _id: u._id
      //             }));

      //         const users = [...memberUsers, ...currentUser];

      //         const resp = await ChatRepository.chatCreate({
      //             chatId: meetingId,
      //             admins: [getUser.uuid],
      //             companyUuid: getUser?.company_uuid,
      //             isGroupChat: true,
      //             groupType: 'MEETING',
      //             contextId: meetingId,
      //             name: requestedData.name,
      //             users: users,
      //             meetMetadata: {
      //                 onCall: requestedData.type === 'INSTANT' ? true : false,
      //                 startedAt: requestedData.type === 'INSTANT' ? new Date() : null,
      //                 startedBy: requestedData.type === 'INSTANT' ? getUser.uuid : null
      //             }
      //         });

      //         if (requestedData.type === 'INSTANT') {
      //             const messagePayload = {
      //                 chatId: meetingId,
      //                 message: [
      //                     {
      //                         type: 'paragraph',
      //                         children: [
      //                             {
      //                                 text: `${getUser?.first_name} ${getUser?.last_name} has started a call`,
      //                             },
      //                         ],
      //                     },
      //                 ],
      //                 attachments: [],
      //                 senderId: getUser.uuid,
      //                 messageType: 'prompt',
      //                 receiverId: [],
      //                 messageId: uuidv4(),
      //             };
      //             console.log("MeetingController ~ createMeeting ~ messagePayload:", messagePayload)

      //             ChatRepository.chatSendMessage(messagePayload);
      //             ChatRepository.chatSendMessage({ ...messagePayload, messageType: 'meet' });
      //         }
      //     }
      // }

      return response.status(200).json(meetApiResponse.data);
    } catch (error) {
      if (error instanceof MeetApiError) {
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

  public updateMeeting = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const getUser = req?.user;
      const requestedData: any = request.body;

      const meetApiResponse = await MeetService.callMeetApi(
        "meeting/update",
        "POST",
        requestedData, // Data if it's a POST request
        getUser,
      );

      return response.status(200).json(meetApiResponse.data);
    } catch (error) {
      if (error instanceof MeetApiError) {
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

  public deleteMeeting = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const getUser = req?.user;
      const requestedData: any = request.body;

      const meetApiResponse = await MeetService.callMeetApi(
        "meeting/delete",
        "POST",
        requestedData, // Data if it's a POST request
        getUser,
      );

      // ChatRepository.chatDestroy({ chatId: requestedData.meetingId });

      return response.status(200).json(meetApiResponse.data);
    } catch (error) {
      if (error instanceof MeetApiError) {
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

  public joinMeeting = async (
    request: Request,
    response: Response,
  ): Promise<any> => {
    try {
      const req = request as RequestWithUser;
      const getUser = req?.user;
      const requestedData: any = request.body;

      // const userSession = await CommonHelper.getUserSession(getUser?.uuid);
      // if (userSession) {
      //   if (!userSession.onCall) {
      //     const meetApiResponse = await MeetService.callMeetApi(
      //       "meeting/join",
      //       "POST",
      //       {
      //         ...requestedData,
      //         companyId: getUser.company_uuid,
      //         userId: getUser.uuid,
      //         name: `${getUser.first_name} ${getUser.last_name}`,
      //         email: getUser.email,
      //       },
      //     );

      //     if (requestedData.action !== "validate") {
      //       ChatRepository.chatMeetJoin({
      //         chatId: requestedData.meetingId,
      //         userID: meetApiResponse?.data?.result?.createdById,
      //         receiverId: getUser.uuid,
      //         skipMeetingInvite: true,
      //       });
      //     }

      //     return response.status(200).json(meetApiResponse.data);
      //   } else {
      //     return response.status(500).send(
      //       new ResponseModel({
      //         success: false,
      //         error: {
      //           message: `You're already on a call.`,
      //         },
      //       }),
      //     );
      //   }
      // } else {
      //   const meetApiResponse = await MeetService.callMeetApi(
      //     "meeting/validate",
      //     "POST",
      //     {
      //       ...requestedData,
      //     },
      //   );

      //   return response.status(200).json(meetApiResponse.data);
      // }

      return;
    } catch (error) {
      if (error instanceof MeetApiError) {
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
}
