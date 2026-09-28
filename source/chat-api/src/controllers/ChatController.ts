import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { ChatRepository } from "@/repositories/ChatRepository";
import { RequestWithUser } from "@/RequestWithUser";
import {
  CreateRequest,
  ICreateChannel,
  StatusUpdate,
} from "@/interfaces/IChatRequest";

export class ChatController extends BaseController {
  public tempRoute = async (request: Request, response: Response) => {
    try {
      //       console.log("ChatController ~ request.body:", request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatSendMessage = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatSendMessage(request.body);
      // console.log("ChatController ~ chatSendMessage ~ result:", result);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatFetch = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatFetch({
        ...request.body,
        groupType: "",
      });

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public agentChatFetch = async (request: Request, response: Response) => {
    try {
      const requestedUserId = request.body?.userID;
      const authenticatedUserId = request.body?.socketUser?.uuid;

      if (!authenticatedUserId || requestedUserId !== authenticatedUserId) {
        return response.status(403).send(
          new ResponseModel({
            success: false,
            error: {
              message: "Access denied.",
            },
          }),
        );
      }

      const result = await ChatRepository.chatFetch({
        ...request.body,
        userID: requestedUserId,
        socketUser: request.body?.socketUser || { uuid: authenticatedUserId },
        groupType: "AI",
      });

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public threadMsgFetch = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.threadMsgFetch(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public updateMemberFromChannel = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.updateMemberFromChannel(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatAttachments = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatAttachments(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatRecordings = async (request: Request, response: Response) => {
    try {
      const req = request as RequestWithUser;
      const getUser = req.user;
      const result = await ChatRepository.chatRecordings(request.body, getUser);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatCreate = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatCreate(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatGetMessages = async (request: Request, response: Response) => {
    try {
      const requestedUserId = request.body?.userID || request.body?.userId;
      const authenticatedUserId = request.body?.socketUser?.uuid;

      if (!authenticatedUserId || requestedUserId !== authenticatedUserId) {
        return response.status(403).send(
          new ResponseModel({
            success: false,
            error: {
              message: "Access denied.",
            },
          }),
        );
      }

      const result = await ChatRepository.chatGetMessages({
        ...request.body,
        userID: requestedUserId,
      });

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatGetPinned = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatGetPinned(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatGetNextMessages = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatGetNextMessages(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatHandleUnread = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatHandleUnread(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatTyping = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatTyping(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatDeleteMessage = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatDeleteMessage(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatRevert = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatRevert(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatDelete = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatDelete(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatDestroy = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatDestroy(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatAddToFavourite = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatAddToFavourite(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUpdateMessage = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatUpdateMessage(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatPinConversation = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatPinConversation(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatPinMessage = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatPinMessage(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatPinFolder = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatPinFolder(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatPinFolderAttachment = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatPinFolderAttachment(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatPinNote = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatPinNote(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatReactOnMessage = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatReactOnMessage(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatCreateFolder = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatCreateFolder(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatDeleteFolder = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatDeleteFolder(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUpdateFolder = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatUpdateFolder(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatGetFolderById = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatGetFolderById(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatCreateNote = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatCreateNote(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatDeleteNote = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatDeleteNote(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUpdateNote = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatUpdateNote(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatGetNoteById = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatGetNoteById(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMakeCall = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatMakeCall(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUpdateCall = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatUpdateCall(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public sendInvite = async (request: Request, response: Response) => {
    try {
      const req = request as RequestWithUser;
      const getUser = req.user;
      const requestedData: CreateRequest = request.body;
      const invite = await ChatRepository.sendInvite(requestedData, getUser);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: invite,
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public createChannel = async (request: Request, response: Response) => {
    try {
      const req = request as RequestWithUser;
      const getUser = req.user;
      const requestedData: ICreateChannel = request.body;
      const invite = await ChatRepository.createChannel(requestedData, getUser);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Channel created successfully",
            ...invite,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public updateChannel = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.updateChannel(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Channel updated successfully",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public deleteChannel = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.deleteChannel(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Channel deleted successfully",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public acceptOrRejectInvite = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const req = request as RequestWithUser;
      const getUser = req.user;
      const requestedData: StatusUpdate = request.body;
      const invite = await ChatRepository.acceptOrRejectInvite(
        requestedData,
        getUser,
      );

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            invite,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public activityList = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.activityList(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public activityCount = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.activityCount(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatSearchMessage = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatSearchMessage(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMeetInitiate = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatMeetInitiate(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMeetTerminate = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatMeetTerminate(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMeetInvite = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatMeetInvite(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMeetInviteAccept = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatMeetInviteAccept(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMeetInviteDecline = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatMeetInviteDecline(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMeetEnd = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatMeetEnd(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMeetLeave = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatMeetLeave(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMeetInviteMissed = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatMeetInviteMissed(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUpdateName = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatUpdateName(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatActivityCreate = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatActivityCreate(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatActivityStatus = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatActivityStatus(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatToggleSubAdmin = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatToggleSubAdmin(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUpdateGroupImage = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatUpdateGroupImage(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatRemoveGroupImage = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatRemoveGroupImage(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatRecentMeeting = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatRecentMeeting(request.body);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatRecentTask = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatRecentTask(request.body);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatCreateEventChannel = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatCreateEventChannel(request.body);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUpdateUserData = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatUpdateUserData(request.body);
      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatManageMute = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatManageMute(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatExitGroup = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatExitGroup(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatMessageSeenList = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatMessageSeenList(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatLeaveBeforeJoin = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatLeaveBeforeJoin(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUserKicked = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatUserKicked(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatUserLeft = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatUserLeft(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatGlobalSearch = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatGlobalSearch(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatJoinWaitingRoom = async (request: Request, response: Response) => {
    try {
      const result = await ChatRepository.chatJoinWaitingRoom(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatApproveWaitingRoom = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatApproveWaitingRoom(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatDeclineWaitingRoom = async (
    request: Request,
    response: Response,
  ) => {
    try {
      const result = await ChatRepository.chatDeclineWaitingRoom(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result,
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public prosodyEvents = async (request: Request, response: Response) => {
    try {
      ChatRepository.prosodyEvents(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public processProsodyEvents = async (
    request: Request,
    response: Response,
  ) => {
    try {
      ChatRepository.processProsodyEvents(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public processRecordingFile = async (
    request: Request,
    response: Response,
  ) => {
    try {
      ChatRepository.processRecordingFile(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatAiAccept = async (request: Request, response: Response) => {
    try {
      ChatRepository.chatAiAccept(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatAiDecline = async (request: Request, response: Response) => {
    try {
      ChatRepository.chatAiDecline(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatEndConversation = async (request: Request, response: Response) => {
    try {
      await ChatRepository.chatEndConversation(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatBotRequest = async (request: Request, response: Response) => {
    try {
      await ChatRepository.chatBotRequest(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatBotRequestList = async (request: Request, response: Response) => {
    try {
      await ChatRepository.chatBotRequestList(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatTranscribeDetail = async (
    request: Request,
    response: Response,
  ) => {
    try {
      await ChatRepository.chatTranscribeDetail(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatTaskUpdate = async (request: Request, response: Response) => {
    try {
      await ChatRepository.chatTaskUpdate(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public chatEventUpdate = async (request: Request, response: Response) => {
    try {
      await ChatRepository.chatEventUpdate(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };

  public userMeetingParticipantUpdate = async (
    request: Request,
    response: Response,
  ) => {
    try {
      await ChatRepository.userMeetingParticipantUpdate(request.body);

      return response.status(200).send(
        new ResponseModel({
          success: true,
          data: {
            message: "Success",
            result: [],
          },
        }),
      );
    } catch (error) {
      return super.handleUnknownError(ApiErrors.ServerError, error, response);
    }
  };
}
