import { NatsController } from "@/controllers/NatsController";
import { HttpException } from "@/exceptions/HttpException";
import CommonHelper from "@/helpers/CommonHelper";
import {
  CreateRequest,
  ICreateChannel,
  IDeleteChannel,
  StatusUpdate,
} from "@/interfaces/IChatRequest";
import { Agency } from "@/models";
import { CallModel } from "@/models/CallModel";
import { ChatActivities } from "@/models/ChatActivityModel";
import { ChatModel } from "@/models/ChatModel";
import { ChatRequest } from "@/models/ChatRequestModel";
import { FolderModel } from "@/models/FolderModel";
import { MeetLogModel } from "@/models/MeetLogModel";
import { MeetParticipantLogModel } from "@/models/MeetParticipantLogModel";
import { eventStatus, MessageModel } from "@/models/MessageModel";
import { NoteModel } from "@/models/NoteModel";
import { ChatActivity } from "@/models/request/IChatActivityAttributes";
import { ChatRequestEnum } from "@/models/request/IChatRequestAttributes";
import { Sort } from "@/routes/interfaces/IRoutesInterface";
import {
  NotificationApiError,
  NotificationApiService,
} from "@/services/NotificationApiService";
import { MeetService } from "@/services/VideoApiService";
import { sleep } from "@/utils/commonUtils";
import mongoose, { now, Types } from "mongoose";
import { col, Op } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import secret from "@/config/secret";
import { NotificationController } from "@/controllers/NotificationController";
import { EventTask } from "@/models/EventTaskModel";
import moment from "moment";
import { MeetingInvite } from "@/models/MeetingInviteModel";
import { ProsodyLogModel } from "@/models/ProsodyLogModel";
import { MainApiService } from "@/services/MainApiService";
import { AIApiService } from "@/services/AIApiService";
import { ChatBotRequestModel } from "@/models/ChatBotRequestModel";
import { ChatUser } from "@/models/request/ChatBotRequestAttributes";
import { groupType } from "@/models/request/ChatAttributes";

export class ChatRepository {
  private static isPendingBotRequestWorkerInitialized = false;
  private static readonly MAX_MESSAGE_PAYLOAD_BYTES = 10 * 1024;

  private static getErrorMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }

    if (typeof error === "object" && error !== null && "message" in error) {
      const { message } = error as { message?: unknown };

      if (typeof message === "string" && message.trim() !== "") {
        return message;
      }
    }

    if (typeof error === "string" && error.trim() !== "") {
      return error;
    }

    return "Unknown error";
  }

  private static throwRepositoryError(error: any): never {
    if (error instanceof HttpException || typeof error?.status === "number") {
      throw error;
    }

    throw new HttpException(422, ChatRepository.getErrorMessage(error));
  }

  private static getPayloadByteLength(payload: unknown): number {
    return Buffer.byteLength(JSON.stringify(payload ?? null), "utf8");
  }

  private static assertMessagePayloadSize(payload: unknown): void {
    if (
      ChatRepository.getPayloadByteLength(payload) >
      ChatRepository.MAX_MESSAGE_PAYLOAD_BYTES
    ) {
      throw new HttpException(413, `Message payload too large.`);
    }
  }

  private static hasVisibleMessageContent(message: any): boolean {
    if (typeof message === "string") {
      return message.trim().length > 0;
    }

    if (Array.isArray(message)) {
      return message.some((item) =>
        ChatRepository.hasVisibleMessageContent(item),
      );
    }

    if (message && typeof message === "object") {
      if (typeof message.text === "string" && message.text.trim().length > 0) {
        return true;
      }

      if (
        message.type === "link" &&
        typeof message.url === "string" &&
        message.url.trim().length > 0
      ) {
        return true;
      }

      if (Array.isArray(message.children)) {
        return ChatRepository.hasVisibleMessageContent(message.children);
      }
    }

    return false;
  }

  private static assertNonEmptyMessagePayload(
    payload: Record<string, any>,
  ): void {
    const hasMessageContent = ChatRepository.hasVisibleMessageContent(
      payload?.message,
    );
    const hasAttachment = Array.isArray(payload?.attachments)
      ? payload.attachments.length > 0
      : Boolean(payload?.attachments);
    const hasVisiblePayload =
      hasMessageContent ||
      hasAttachment ||
      Boolean(payload?.gif) ||
      Boolean(payload?.poll) ||
      Boolean(payload?.event) ||
      Boolean(payload?.task);

    if (!hasVisiblePayload) {
      throw new HttpException(422, `Message body cannot be empty.`);
    }
  }

  private static getValidPage(page: any): number {
    if (page === undefined || page === null || page === "") return 1;

    const numericPage = Number(page);

    if (!Number.isInteger(numericPage) || numericPage < 1) {
      throw new HttpException(422, `page must be a positive number.`);
    }

    return numericPage;
  }

  private static assertPollVoteRules(
    poll: any,
    isMultipleChoice: boolean,
  ): void {
    if (!poll) return;

    const options = Array.isArray(poll?.options) ? poll.options : [];
    if (isMultipleChoice) return;

    const voterOptionCount = new Map<string, number>();

    for (const option of options) {
      const votes = Array.isArray(option?.votes) ? option.votes : [];

      for (const userId of votes) {
        voterOptionCount.set(userId, (voterOptionCount.get(userId) || 0) + 1);
      }
    }

    const duplicateVoter = [...voterOptionCount.entries()].find(
      ([, count]) => count > 1,
    );

    if (duplicateVoter) {
      throw new HttpException(
        422,
        `User cannot vote for multiple poll options.`,
      );
    }
  }

  private static formatMemberNames(names: string[]): string {
    const memberNames = names
      .map((name: string) => name?.trim())
      .filter(Boolean);

    if (memberNames.length === 0) return "User";
    if (memberNames.length === 1) return memberNames[0];
    if (memberNames.length === 2) return memberNames.join(" and ");

    return `${memberNames.slice(0, -1).join(", ")} and ${memberNames[memberNames.length - 1]}`;
  }

  private static getCallMetaData(meetLog: any): any {
    const startAt = meetLog?.startAt ? new Date(meetLog.startAt) : null;
    const endAt = meetLog?.endAt ? new Date(meetLog.endAt) : null;
    const duration =
      startAt && endAt
        ? Math.max(0, Math.floor((endAt.getTime() - startAt.getTime()) / 1000))
        : 0;

    return {
      isActive: meetLog?.isActive,
      startAt: meetLog?.startAt,
      endAt: meetLog?.endAt,
      duration,
    };
  }

  private static async assertChatUserAccess(
    chatId: string,
    userId?: string,
  ): Promise<void> {
    if (!chatId || !userId) {
      throw new HttpException(403, `Access denied.`);
    }

    const chat = await ChatModel.exists({
      chatId,
      "users.uuid": userId,
      isDeleted: false,
    });

    if (!chat) {
      throw new HttpException(403, `Access denied.`);
    }
  }

  private static getAuthenticatedUserId(req: any): string | undefined {
    return req?.socketUser?.uuid;
  }

  private static requiresAuthenticatedSender(req: any): boolean {
    return Boolean(
      req?.socketUser ||
      req?.parentMsgId ||
      !req?.messageType ||
      req?.messageType === "message",
    );
  }

  private static async emitCallLogMessageUpdated(
    chat: any,
    meetLog: any,
  ): Promise<void> {
    if (!chat || !meetLog?._id) return;

    const message = await MessageModel.findOne({
      chatId: chat.chatId,
      meetLogId: meetLog._id,
      messageType: "prompt",
      isParentThread: true,
      isDeleted: false,
    })
      .lean()
      .populate([{ path: "replyOf", strictPopulate: false }]);

    if (!message) return;

    const payload = {
      ...message,
      callMetaData: ChatRepository.getCallMetaData(meetLog),
    };

    for (const rcId of chat.users || []) {
      const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
      if (receiverSocketID) {
        receiverSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "message-updated",
              payload,
            });
          }
        });
      }
    }
  }

  private static async handleAbandonedBotRequest(req: any): Promise<void> {
    const receiverSocketId = req?.users.map((user: any) => user.id);

    NatsController.publishEvent("socket.emitSocketId", {
      socketId: receiverSocketId,
      emitter: "ai-chat-abandoned",
      payload: { chatId: req?.chatId, status: "abandoned" },
    });

    NatsController.publishEvent("socket.emitSocketId", {
      socketId: req?.chatId,
      emitter: "bot-chat-abandoned",
      payload: { chatId: req?.chatId },
    });
  }

  public static initializePendingBotRequestWorker(): void {
    if (this.isPendingBotRequestWorkerInitialized) return;
    this.isPendingBotRequestWorkerInitialized = true;

    setInterval(async () => {
      try {
        const cutoff = new Date(Date.now() - 10 * 60 * 1000);

        while (true) {
          const req = await ChatBotRequestModel.findOneAndUpdate(
            {
              status: "pending",
              createdAt: { $lte: cutoff },
            },
            {
              $set: { status: "abandoned", endedAt: new Date() },
            },
            {
              new: true,
              sort: { createdAt: 1 },
            },
          );

          if (!req) break;

          this.handleAbandonedBotRequest(req);
        }
      } catch (err) {
        console.error(
          "ChatRepository ~ initializePendingBotRequestWorker - err:",
          err,
        );
      }
    }, 60 * 1000);
  }

  public static async chatSendMessage(req: any): Promise<any> {
    try {
      const {
        senderId,
        receiverId,
        companyUuid,
        messageType,
        chatId,
        socketUser,
      } = req;
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);

      if (
        !authenticatedUserId &&
        ChatRepository.requiresAuthenticatedSender(req)
      ) {
        throw new HttpException(403, `Access denied.`);
      }

      if (authenticatedUserId && senderId !== authenticatedUserId) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      req = await CommonHelper.filterBadWords(req);
      //       console.log("ChatRepository ~ chatSendMessage ~ req:", req);

      const chat = await ChatModel.findOne({
        chatId,
        isDeleted: false,
        ...(authenticatedUserId ? { "users.uuid": authenticatedUserId } : {}),
      });
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];
      req = { ...req, receiverId: validReceiverId };

      const [msg, senderSocketID] = await Promise.all([
        this.storeMessageToDB(req),
        CommonHelper.getSession(senderId),
      ]);
      const senderName =
        `${socketUser?.first_name || ""} ${socketUser?.last_name || ""}`.trim() ||
        socketUser?.name ||
        "";
      const messagePayload = senderName
        ? {
            ...(typeof msg?.message?.toObject === "function"
              ? msg.message.toObject()
              : msg.message),
            senderName,
          }
        : msg.message;

      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "get-message",
              payload: messagePayload,
            });
          }
        });
      }

      // for (const rcId of receiverId) {
      validReceiverId.forEach(async (rcId: any) => {
        const receiver = msg?.chat?.users.find((x: any) => x.uuid === rcId);

        if (receiver) {
          if (!receiver.inviteStatus || receiver.inviteStatus !== "PENDING") {
            const receiverSocketID = await CommonHelper.getSession(rcId);
            if (receiverSocketID) {
              receiverSocketID?.forEach((socket: any) => {
                if (socket?.socketId.length > 0) {
                  if (msg?.chat?.isHidden?.includes(rcId)) {
                    NatsController.publishEvent("socket.emitSocketId", {
                      socketId: socket?.socketId,
                      emitter: "chat-update",
                      payload: {
                        ...msg.chat,
                        isHidden: [],
                        mode: "chat-updated",
                      },
                    });
                  }

                  NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socket?.socketId,
                    emitter: "get-message",
                    payload: messagePayload,
                  });

                  if (messageType === "meet") {
                    NatsController.publishEvent("socket.emitSocketId", {
                      socketId: socket?.socketId,
                      emitter: "meet-invite",
                      payload: msg.message,
                    });

                    CommonHelper.notifyViaPush(
                      rcId,
                      msg?.message?.chatId,
                      "voip",
                      msg?.message?.callType,
                      msg.message,
                    );
                  } else {
                    if (
                      msg.message.messageType === "message" &&
                      !chat.isMuted.includes(rcId)
                    ) {
                      CommonHelper.notifyViaPush(
                        rcId,
                        msg?.message?.chatId,
                        "normal",
                        msg?.message?.callType,
                        msg.message,
                      );
                    }
                  }
                }
              });
            } else {
              if (messageType === "meet") {
                CommonHelper.notifyViaPush(
                  rcId,
                  msg?.message?.chatId,
                  "voip",
                  msg?.message?.callType,
                  msg.message,
                );
              } else {
                if (
                  msg.message.messageType === "message" &&
                  !chat.isMuted.includes(rcId)
                ) {
                  CommonHelper.notifyViaPush(
                    rcId,
                    msg?.message?.chatId,
                    "normal",
                    msg?.message?.callType,
                    msg.message,
                  );
                }
              }
            }
          }
        }
      });

      const mentionUserId = await CommonHelper.getMentionUserId(msg.message);

      mentionUserId.forEach(async (userId: any) => {
        const receiver = msg?.chat?.users.find((x: any) => x.uuid === userId);

        if (receiver) {
          if (!receiver.inviteStatus || receiver.inviteStatus !== "PENDING") {
            const activity = await ChatActivities.create({
              fromUUID: senderId,
              toUUID: userId,
              activity: msg?.message,
              chatId: msg?.message?.chatId,
              companyId: companyUuid || null,
              type: ChatActivity.MENTION,
            });

            CommonHelper.notifyViaEvent("activity-append", activity, userId);
            CommonHelper.notifyActivityCount(userId);
          }
        }
      });

      return msg;
    } catch (err) {
      console.error("ChatRepository ~ chatSendMessage - err:", err);
      throw err;
    }
  }

  public static async chatFetch(req: any): Promise<any> {
    const { userID: userId, socketId, groupType = "", socketUser } = req;
    const emitter = groupType === "AI" ? "get-agent-chats" : "get-chats";
    let response = { chats: [] };

    try {
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);

      if (!authenticatedUserId || userId !== authenticatedUserId) {
        throw new HttpException(403, "Access denied.");
      }

      const chatQuery: any = {
        isDeleted: false,
        users: { $elemMatch: { uuid: userId } },
      };

      if (groupType === "AI") {
        chatQuery.groupType = "AI";
      } else {
        chatQuery.groupType = { $ne: "MEETING" };
      }

      const chats: any = await ChatModel.find(
        chatQuery,
        { inviteStatus: 0 },
        { lean: true },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (chats && chats?.length > 0) {
        response = { ...response, chats };
      }

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter,
        payload: response,
      });
    } catch (err) {
      console.error("ChatRepository ~ chatFetch - err:", err);
      throw err;
    }

    return response;
  }

  public static async threadMsgFetch(req: any): Promise<any> {
    const { parentMsgId } = req;
    let response = { threads: [] };

    try {
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);
      if (!authenticatedUserId) {
        throw new HttpException(403, `Access denied.`);
      }

      const parentMessage = await MessageModel.findOne({
        messageId: parentMsgId,
        isDeleted: false,
      })
        .select("chatId")
        .lean();

      if (!parentMessage?.chatId) {
        throw new HttpException(422, `Invalid parentMsgId.`);
      }

      await ChatRepository.assertChatUserAccess(
        parentMessage.chatId,
        authenticatedUserId,
      );

      const threads: any = await MessageModel.find({
        isParentThread: { $in: [null, false] },
        chatId: parentMessage.chatId,
        parentMsgId,
      }).lean();

      if (threads && threads?.length > 0) {
        response = { ...response, threads };
      }
    } catch (err) {
      console.error("ChatRepository ~ threadMsgFetch - err:", err);
      ChatRepository.throwRepositoryError(err);
    }

    return response;
  }

  public static async updateMemberFromChannel(req: any): Promise<any> {
    const { chatId, action, socketUser } = req;
    const senderId = socketUser?.uuid;
    const initiatorName = `${req.socketUser?.first_name} ${req.socketUser?.last_name}`;
    const members = req?.members ?? [];

    const normalizedMembers = members
      .map((member: any) =>
        typeof member === "string"
          ? { uuid: member, name: "", email: "", extension: "" }
          : {
              uuid: member?.uuid,
              name: member?.name || "",
              email: member?.email || "",
              extension: member?.extension || "",
            },
      )
      .filter((member: any) => Boolean(member.uuid));

    const uniqueMembers = normalizedMembers.filter(
      (member: any, index: number, list: any[]) =>
        list.findIndex((m: any) => m.uuid === member.uuid) === index,
    );
    const memberIds = uniqueMembers.map((member: any) => member.uuid);

    let response = { chat: {} };
    let updatedChat: any;

    const existingChat = await ChatModel.findOne(
      { chatId },
      { users: 1, groupType: 1 },
    ).lean();

    const existingUserIds = new Set(
      (existingChat?.users || []).map((user: any) => user.uuid),
    );

    const userMap = new Map<string, string>(
      (existingChat?.users || []).map(
        (user: any) => [user.uuid, user.name] as [string, string],
      ),
    );

    try {
      if (action === "remove") {
        updatedChat = await ChatModel.findOneAndUpdate(
          { chatId },
          {
            $pull: {
              users: { uuid: { $in: memberIds } },
              subAdmins: { $in: memberIds },
              "permissions.send_message.value": { $in: memberIds },
              "permissions.file_sharing.value": { $in: memberIds },
              "permissions.download_files.value": { $in: memberIds },
              "permissions.forward_files.value": { $in: memberIds },
              "permissions.make_audio_video_calls.value": { $in: memberIds },
              "permissions.screen_share.value": { $in: memberIds },
              "permissions.edit_message.value": { $in: memberIds },
              "permissions.delete_message.value": { $in: memberIds },
              "permissions.add_remove_participants.value": { $in: memberIds },
              "permissions.edit_channel_name.value": { $in: memberIds },
            },
            $unset: Object.fromEntries(
              memberIds.map((id: string) => [`metaData.unReads.${id}`, ""]),
            ),
          },
          { new: true },
        );
      } else {
        const membersToAdd = uniqueMembers.filter(
          (member: any) => !existingUserIds.has(member.uuid),
        );

        const updateDoc: any = {};

        if (membersToAdd.length > 0) {
          updateDoc.$push = { users: { $each: membersToAdd } };
          updateDoc.$set = Object.fromEntries(
            membersToAdd.map((member: any) => [
              `metaData.unReads.${member.uuid}`,
              0,
            ]),
          );
        }

        updatedChat =
          Object.keys(updateDoc).length > 0
            ? await ChatModel.findOneAndUpdate({ chatId }, updateDoc, {
                new: true,
              })
            : await ChatModel.findOne({ chatId });
      }

      response.chat = updatedChat;
    } catch (err) {
      console.error("ChatRepository ~ updateMemberFromChannel - err:", err);
    }

    const existingUsers =
      updatedChat?.users?.map((user: any) => user.uuid) || [];

    const notifyUsers =
      action === "remove"
        ? [...new Set([...existingUsers, ...memberIds])]
        : existingUsers;

    notifyUsers.forEach((uuid: string) => {
      CommonHelper.notifyViaEvent("channel-update", response, uuid);
    });

    let alertMessage = "";

    if (existingChat?.groupType != groupType.MEETING && action === "add") {
      const alertMembers = uniqueMembers.filter(
        (member: any) => !existingUserIds.has(member.uuid),
      );

      if (alertMembers.length > 0) {
        const memberNames = alertMembers.map(
          (member: any) => member.name || "User",
        );
        alertMessage = `${initiatorName} added ${ChatRepository.formatMemberNames(memberNames)} to the team`;
      }
    } else if (
      existingChat?.groupType != groupType.MEETING &&
      action === "remove"
    ) {
      alertMessage =
        memberIds.length === 1 && memberIds[0] === req?.userID
          ? `${userMap.get(memberIds[0]) || initiatorName} left the team`
          : `${initiatorName} removed ${ChatRepository.formatMemberNames(
              memberIds.map((id: string) => userMap.get(id) || "User"),
            )} from the team`;
    }

    if (alertMessage) {
      const messagePayload = {
        chatId: chatId,
        message: [
          {
            type: "paragraph",
            children: [
              {
                text: alertMessage,
              },
            ],
          },
        ],
        attachments: [],
        senderId: senderId,
        messageType: "prompt",
        receiverId: notifyUsers,
        messageId: uuidv4(),
      };

      ChatRepository.chatSendMessage({ ...messagePayload });
    }

    return response;
  }

  public static async chatCreate(req: any): Promise<any> {
    try {
      //       console.log("ChatRepository ~ chatCreate ~ req:", req);
      const isExistChat = await ChatModel.exists({ chatId: req?.chatId });
      if (isExistChat) {
        throw new HttpException(422, `This Chat is already exist`);
      }

      const requestedGroupType = req?.groupType || groupType.CHAT;
      const companyUuid = req?.company_uuid || req?.companyUuid;
      const chatName = req?.name?.trim() || "";

      if (requestedGroupType === groupType.CHANNEL) {
        if (!companyUuid) {
          throw new HttpException(422, `company_uuid is required for channel`);
        }

        const isExistChannelName = await ChatModel.exists({
          companyUuid,
          groupType: groupType.CHANNEL,
          name: chatName,
          isDeleted: { $ne: true },
        });

        if (isExistChannelName) {
          throw new HttpException(
            422,
            `A team with this name already exists for this company. Please enter a unique team name.`,
          );
        }
      }

      const meta = req?.metaData || {};
      const usersArray = req?.users?.map((user: any) => user?.uuid);
      const users = req?.users;
      const initiatorName = `${req.socketUser?.first_name} ${req.socketUser?.last_name}`;
      const senderId = req.socketUser?.uuid;
      const receiverId = users
        .filter((u: any) => u.uuid !== senderId)
        .map((u: any) => u.uuid);

      const chat = await ChatModel.create({
        admins: req.admins,
        chatId: req?.chatId,
        siteId: req?.siteId,
        companyUuid,
        isGroupChat: req?.isGroupChat || false,
        groupType: requestedGroupType,
        contextId: req?.contextId || null,
        isHidden: [],
        favoriteChats: [],
        name:
          requestedGroupType === groupType.CHANNEL ? chatName : req?.name || "",
        description: req?.description || "",
        users: users,
        metaData: {
          ...meta,
          unReads:
            usersArray?.reduce((acc: any, user: any) => {
              acc[user] = 0;
              return acc;
            }, {}) || {},
          lastMessage: "",
          lastMessageTimeStamp: "",
          pinnedBy: [],
        },
        meetMetadata: req?.meetMetadata || {
          onCall: false,
          startedAt: null,
          startedBy: null,
          callType: null,
        },
        permissions: req?.permissions,
        privacy_settings: req?.privacy_settings || "private",
        avatar: req?.avatar || "",
      });

      /**When a chat is initiated, it should indicate who started the conversation. */
      if (chat?.groupType !== "MEETING") {
        const messagePayload = {
          chatId: chat.chatId,
          message: [
            {
              type: "paragraph",
              children: [
                {
                  text: `${initiatorName} has started the conversation`,
                },
              ],
            },
          ],
          attachments: [],
          senderId: senderId,
          messageType: "prompt",
          receiverId: receiverId,
          messageId: uuidv4(),
        };

        ChatRepository.chatSendMessage({ ...messagePayload });

        if (req?.groupType === groupType.CHANNEL) {
          const addedMemberNames = users
            .filter((user: any) => user.uuid !== senderId)
            .map((user: any) => user.name || "User");

          if (addedMemberNames.length > 0) {
            ChatRepository.chatSendMessage({
              chatId: chat.chatId,
              message: [
                {
                  type: "paragraph",
                  children: [
                    {
                      text: `${initiatorName} added ${ChatRepository.formatMemberNames(addedMemberNames)} to the team`,
                    },
                  ],
                },
              ],
              attachments: [],
              senderId: senderId,
              messageType: "prompt",
              receiverId: receiverId,
              messageId: uuidv4(),
            });
          }
        }
      }
      /**When a chat is initiated, it should indicate who started the conversation. */

      if (usersArray && usersArray.length > 0) {
        usersArray?.forEach(async (user: any) => {
          const sessions = await CommonHelper.getSession(user);
          if (sessions) {
            sessions?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "received-new-chat",
                  payload: chat,
                });
              }
            });
          }
        });
      }

      await sleep(500);

      return chat;
    } catch (err) {
      console.error("ChatRepository ~ chatCreate - err:", err);
      throw err;
    }
  }

  public static async chatGetMessages(req: any): Promise<any> {
    const {
      chatId,
      messageId,
      direction,
      cursor,
      socketId,
      userID,
      socketUser,
    } = req;
    let response: any = { chats: [], chatId };

    try {
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);

      if (!authenticatedUserId || userID !== authenticatedUserId) {
        throw new HttpException(403, "Access denied.");
      }

      await ChatRepository.assertChatUserAccess(chatId, authenticatedUserId);

      const limit = 30;
      let sort: any = { createdAt: -1 };

      let query: any = {
        parentMsgId: { $in: [null, ""] },
        isHidden: { $nin: [userID] },
        chatId,
      };

      if (messageId) {
        const anchorMsg: any = await MessageModel.findOne({
          chatId,
          messageId,
        }).lean();
        if (anchorMsg) {
          query = { ...query, createdAt: { $gte: anchorMsg.createdAt } };
          sort = { ...sort, createdAt: 1 };
        }
      } else if (direction === "up") {
        sort = { ...sort, createdAt: -1 };

        if (cursor) {
          query = { ...query, createdAt: { $lt: cursor } };
        }
      } else if (direction === "down") {
        sort = { ...sort, createdAt: 1 };

        if (cursor) {
          query = { ...query, createdAt: { $gt: cursor } };
        }
      }

      const chats: any = await MessageModel.find(query)
        .lean()
        .sort(sort)
        .limit(limit)
        .populate([{ path: "replyOf", strictPopulate: false }]);

      if (chats?.length > 0) {
        const callLogMessages = chats.filter(
          (chat: any) =>
            chat?.messageType === "prompt" &&
            chat?.isParentThread === true &&
            chat?.meetLogId,
        );
        const meetLogIds = [
          ...new Set(
            callLogMessages.map((chat: any) => String(chat.meetLogId)),
          ),
        ];
        const meetLogs =
          meetLogIds.length > 0
            ? await MeetLogModel.find({ _id: { $in: meetLogIds } }).lean()
            : [];
        const meetLogMap = new Map(
          meetLogs.map((meetLog: any) => [String(meetLog._id), meetLog]),
        );

        response.chats = chats.reverse().map((chat: any) => {
          if (
            chat?.messageType !== "prompt" ||
            chat?.isParentThread !== true ||
            !chat?.meetLogId
          ) {
            return {
              ...chat,
              callMetaData: null,
            };
          }

          const meetLog = meetLogMap.get(String(chat.meetLogId));
          if (!meetLog) {
            return {
              ...chat,
              callMetaData: null,
            };
          }

          return {
            ...chat,
            callMetaData: ChatRepository.getCallMetaData(meetLog),
          };
        });
      }

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter: "message-list",
        payload: response,
      });

      return response;
    } catch (err) {
      console.error("ChatRepository ~ chatGetMessages - err:", err);
      throw err;
    }
  }

  public static async chatGetPinned(req: any): Promise<any> {
    const { chatId, socketId, socketUser } = req;
    let response: any = { chats: [], chatId };

    try {
      await ChatRepository.assertChatUserAccess(
        chatId,
        ChatRepository.getAuthenticatedUserId(req),
      );

      const chats = await MessageModel.find({
        chatId,
        isPinned: { $exists: true, $nin: ["", null] },
      });
      if (chats && chats?.length > 0) {
        response.chats = chats;
      }

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter: "pinned-list",
        payload: response,
      });

      return response;
    } catch (err) {
      console.error("ChatRepository ~ chatGetPinned - err:", err);
      throw err;
    }
  }

  public static async chatGetNextMessages(req: any): Promise<any> {
    const { chatId, socketId, socketUser } = req;
    let response: any = { chats: [], chatId };

    try {
      await ChatRepository.assertChatUserAccess(
        chatId,
        ChatRepository.getAuthenticatedUserId(req),
      );

      const chats = await MessageModel.find({ chatId });
      if (chats && chats?.length > 0) {
        response.chats = chats;
      }

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter: "message-list-next",
        payload: response,
      });

      return response;
    } catch (err) {
      console.error("ChatRepository ~ chatGetNextMessages - err:", err);
      throw err;
    }
  }

  public static async chatHandleUnread(req: any): Promise<any> {
    try {
      const { chatId, userId, type, socketUser } = req;
      let response: any = { chats: [], chatId };
      const limit = 30;
      let sort: any = { createdAt: -1 };
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);

      if (!authenticatedUserId || authenticatedUserId !== userId) {
        throw new HttpException(403, "Access denied.");
      }

      await ChatRepository.assertChatUserAccess(chatId, authenticatedUserId);

      // await ChatModel.findOneAndUpdate(
      //     { chatId: chatId, "users.uuid": userId },
      //     {
      //         ...(type == "unread") && { $inc: { "users.$.unreadMsg": 1 }, },
      //         ...(type == "read") && { $set: { "users.$.unreadMsg": 0 }, }
      //     },
      // );

      const result: any = await ChatModel.findOneAndUpdate(
        { chatId },
        {
          ...(type === "unread" && { $inc: { "users.$[u].unreadMsg": 1 } }),
          ...(type === "read" && { $set: { "users.$[u].unreadMsg": 0 } }),
        },
        {
          arrayFilters: [{ "u.uuid": userId }],
        },
      );

      if (type === "read") {
        await MessageModel.updateMany(
          {
            chatId,
            senderId: { $ne: userId },
            $or: [
              { seenBy: { $exists: false } },
              { "seenBy.userId": { $ne: userId } },
            ],
          },
          {
            $push: {
              seenBy: {
                userId,
                seenAt: new Date(),
              },
            },
          },
        );

        // Returning latest chat with updated seen statuses
        const chats: any = await MessageModel.find({
          chatId: chatId,
          isHidden: { $nin: [userId] },
        })
          .lean()
          .sort(sort)
          .limit(limit)
          .populate([{ path: "replyOf", strictPopulate: false }]);

        if (chats?.length > 0) {
          response.chats = [...chats.reverse()];
        }

        const receiverId = result.users
          ?.filter(
            (u: any) =>
              u.uuid !== userId && u.inviteStatus !== "PENDING" && !u.isGuest,
          )
          ?.map((u: any) => u.uuid);

        receiverId.forEach(async (rcId: any) => {
          if (rcId === userId) return;

          const receiverSocketID = await CommonHelper.getSession(rcId);
          if (receiverSocketID) {
            const receiverChats: any = await MessageModel.find({
              chatId,
              parentMsgId: { $in: [null, ""] },
              isDeleted: false,
              isHidden: { $nin: [rcId] },
            })
              .lean()
              .sort(sort)
              .limit(limit)
              .populate([{ path: "replyOf", strictPopulate: false }]);

            const receiverResponse = {
              chatId,
              chats:
                receiverChats?.length > 0 ? [...receiverChats.reverse()] : [],
            };

            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0 && socket?.socketId !== userId) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "message-seen-response",
                  payload: receiverResponse,
                });
              }
            });
          }
        });
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatHandleUnread - err:", err);
      throw err;
    }
  }

  public static async chatTyping(req: any): Promise<any> {
    try {
      const { chatId, receiverId } = req;
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);
      let validReceiverId = Array.isArray(receiverId) ? receiverId : [];

      if (chatId && authenticatedUserId) {
        const chat = await ChatModel.findOne({
          chatId,
          "users.uuid": authenticatedUserId,
          isDeleted: false,
        }).lean();
        if (!chat) {
          throw new HttpException(403, `Access denied.`);
        }

        const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
        validReceiverId = validReceiverId.filter((id: string) =>
          chatUserIds.has(id),
        );
      }

      validReceiverId.forEach(async (rcId: any) => {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "get-typing",
                payload: req,
              });
            }
          });
        }
      });

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatTyping - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatDeleteMessage(req: any): Promise<any> {
    try {
      const { messageId, chatId, socketUser } = req;
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);

      await ChatRepository.assertChatUserAccess(chatId, authenticatedUserId);

      const existingMessage = await MessageModel.findOne({
        messageId,
        chatId,
        isDeleted: false,
      })
        .select("senderId")
        .lean();

      if (!existingMessage) {
        throw new Error(`Invalid messageId.`);
      }

      if (existingMessage.senderId !== authenticatedUserId) {
        throw new HttpException(403, `Access denied.`);
      }

      const message = await MessageModel.findOneAndUpdate(
        {
          messageId,
          chatId,
          senderId: authenticatedUserId,
        },
        { $set: { isDeleted: true } },
        { lean: true, new: true },
      );
      if (!message) {
        throw new Error(`Invalid messageId.`);
      }

      const attachmentFilenamesToRemove = Array.isArray(message?.attachments)
        ? message.attachments
            .map(
              (file: any) =>
                file?.filename ||
                file?.serverFileName ||
                file?.fileName ||
                file?.name ||
                "",
            )
            .filter((filename: string) => Boolean(filename))
        : [];

      if (attachmentFilenamesToRemove.length > 0) {
        await FolderModel.updateMany(
          {
            chatId: message.chatId,
            "attachments.messageId": message.messageId,
          },
          {
            $pull: {
              attachments: {
                messageId: message.messageId,
              },
            },
          },
        );

        // Backward compatibility: cleanup older folder attachment records
        // created before messageId was stored.
        await FolderModel.updateMany(
          {
            chatId: message.chatId,
            attachments: {
              $elemMatch: {
                messageId: { $in: [null, ""] },
                filename: { $in: attachmentFilenamesToRemove },
              },
            },
          },
          {
            $pull: {
              attachments: {
                messageId: { $in: [null, ""] },
                filename: { $in: attachmentFilenamesToRemove },
              },
            },
          },
        );
      }

      const lastMessage = await MessageModel.findOne(
        { chatId: message.chatId, isDeleted: false },
        { _id: 1 },
      ).sort({ createdAt: -1 });

      const result: any = await ChatModel.findOneAndUpdate(
        { chatId: message.chatId },
        {
          $set: { lastMessage: lastMessage?._id || null },
        },
        {
          new: true,
        },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      result.users.forEach(async (rcId: any) => {
        const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              if (message?.isPinned) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "message-pinned",
                  payload: message,
                });
              }

              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "message-deleted",
                payload: message,
              });

              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "chat-update",
                payload: { ...result.toObject(), mode: "chat-updated" },
              });
            }
          });
        }
      });

      return message;
    } catch (err) {
      console.error("ChatRepository ~ chatDeleteMessage - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatRevert(req: any): Promise<any> {
    const { senderId, chatId, socketUser } = req;

    try {
      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const result = await ChatModel.findOne({ chatId });
      if (result && Object.keys(result).length > 0) {
        const hiddenArr = result?.isHidden || [];
        const element = hiddenArr.find((id) => id === senderId) || [];

        if (element) {
          const newHiddenArray = hiddenArr.filter((id) => id !== senderId);
          await ChatModel.findOneAndUpdate(
            { chatId },
            { $set: { isHidden: newHiddenArray } },
          );
          const senderSocketID = await CommonHelper.getSession(senderId);
          if (senderSocketID) {
            senderSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-reverted",
                  payload: { chatId },
                });
              }
            });
          }
        }
      }

      return { chatId };
    } catch (err) {
      console.error("ChatRepository ~ chatRevert - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatDelete(req: any): Promise<any> {
    const { senderId, chatId, socketUser } = req;

    try {
      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const chat = await ChatModel.findOne({
        chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const result = chat;

      if (result && Object.keys(result).length > 0) {
        const hiddenArr = result?.isHidden || [];
        const element = hiddenArr.find((id) => id === senderId);

        if (!element) {
          hiddenArr.push(senderId);

          await ChatModel.findOneAndUpdate(
            { chatId },
            { $set: { isHidden: hiddenArr } },
          );
          await MessageModel.updateMany(
            { chatId },
            { $set: { isHidden: hiddenArr } },
          );

          const senderSocketID = await CommonHelper.getSession(senderId);
          if (senderSocketID) {
            senderSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-deleted",
                  payload: { chatId },
                });
              }
            });
          }
        }
      }

      return { chatId };
    } catch (err) {
      console.error("ChatRepository ~ chatDelete - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatDestroy(req: any): Promise<any> {
    const { chatId } = req;

    try {
      const queryResult = await ChatModel.findOneAndUpdate(
        { chatId: chatId },
        {
          $set: { isDeleted: true },
        },
        {
          new: true,
        },
      );

      if (queryResult) {
        for (const rcId of queryResult.users) {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...queryResult.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        }

        if (queryResult?.groupType === "MEETING") {
          const messageResult = await MessageModel.findOne({
            messageType: "event",
            "event.meetingId": chatId,
          });

          if (messageResult) {
            ChatRepository.chatDeleteMessage({
              messageId: messageResult?.messageId,
              senderId: messageResult?.senderId,
              receiverId: messageResult?.receiverId,
              chatId: messageResult?.chatId,
              socketUser: { uuid: messageResult?.senderId },
            });
          }
        }

        return true;
      } else {
        const messageResult = await MessageModel.findOne({
          messageType: "event",
          "event.meetingId": chatId,
        });

        if (messageResult) {
          ChatRepository.chatDeleteMessage({
            messageId: messageResult?.messageId,
            senderId: messageResult?.senderId,
            receiverId: messageResult?.receiverId,
            chatId: messageResult?.chatId,
            socketUser: { uuid: messageResult?.senderId },
          });
        }

        throw new HttpException(422, `Incorrect chatId or access denied.`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatDestroy - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatAddToFavourite(req: any): Promise<any> {
    const { senderId, chatId, socketUser } = req;

    try {
      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const chat = await ChatModel.findOne({
        chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const result = chat;
      if (result && Object.keys(result).length > 0) {
        const favArr = result?.favoriteChats || [];

        const element = favArr.find((id) => id === senderId);
        if (!element) {
          favArr.push(senderId);
          await ChatModel.findOneAndUpdate(
            { chatId },
            { $set: { favoriteChats: favArr } },
          );
          const senderSocketID = await CommonHelper.getSession(senderId);
          if (senderSocketID) {
            senderSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "fav-added",
                  payload: { chatId },
                });
              }
            });
          }
        } else {
          const favArr = result?.favoriteChats || [];
          const newFavArray = favArr.filter((id) => id !== senderId);
          await ChatModel.findOneAndUpdate(
            { chatId },
            { $set: { favoriteChats: newFavArray } },
          );
          const senderSocketID = await CommonHelper.getSession(senderId);
          if (senderSocketID) {
            senderSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "fav-removed",
                  payload: { chatId },
                });
              }
            });
          }
        }
      }

      return { chatId };
    } catch (err) {
      console.error("ChatRepository ~ chatAddToFavourite - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUpdateMessage(req: any): Promise<any> {
    try {
      req = typeof req?.toObject === "function" ? req.toObject() : req;
      req = await CommonHelper.filterBadWords(req);
      delete req?.callMetaData;
      delete req?.createdAt;
      delete req?.updatedAt;
      ChatRepository.assertMessagePayloadSize(req?.message);

      const {
        messageId,
        chatId,
        message,
        attachments = [],
        poll = null,
        event = null,
        task = null,
        fromCall,
        socketUser,
      } = req;
      let newMessage: any = {};
      let response = {};
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);

      await ChatRepository.assertChatUserAccess(chatId, authenticatedUserId);

      const existingMessage: any = await MessageModel.findOne({
        messageId,
        chatId,
        isDeleted: false,
      }).lean();

      if (!existingMessage) {
        throw new Error(`Message not found for messageId: ${messageId}`);
      }

      const isPollMessage = existingMessage?.messageType === "poll";

      if (!isPollMessage && existingMessage?.senderId !== authenticatedUserId) {
        throw new HttpException(403, `Access denied.`);
      }

      if (isPollMessage) {
        if (!poll) {
          throw new HttpException(422, `Poll data is required.`);
        }

        ChatRepository.assertPollVoteRules(
          poll,
          Boolean(existingMessage?.poll?.isMultipleChoice),
        );
      }

      if (fromCall) {
        newMessage = await MessageModel.findOneAndUpdate(
          {
            messageId,
            chatId,
            senderId: authenticatedUserId,
            isDeleted: false,
          },
          { isEdited: true, ...req },
          { new: true, lean: true },
        )
          .select("-_id alertContent chatId messageId")
          .populate([{ path: "replyOf", strictPopulate: false }]);
      } else {
        newMessage = await MessageModel.findOneAndUpdate(
          {
            messageId,
            chatId,
            ...(!isPollMessage && { senderId: authenticatedUserId }),
            isDeleted: false,
          },
          { $set: { isEdited: true, message, attachments, poll, event, task } },
          { new: true, lean: true },
        ).populate([{ path: "replyOf", strictPopulate: false }]);
      }

      if (!newMessage) {
        throw new Error(`Message not found for messageId: ${messageId}`);
      }

      const result = await ChatModel.findOneAndUpdate(
        { chatId: newMessage.chatId },
        {
          new: true,
        },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (result)
        for (const rcId of result.users) {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                if (fromCall) {
                  response = { ...response, messageId, chatId, ...newMessage };

                  NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socket?.socketId,
                    emitter: "message-updated",
                    payload: response,
                  });
                } else {
                  response = { messageId, chatId, message, ...newMessage };

                  NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socket?.socketId,
                    emitter: "message-updated",
                    payload: response,
                  });
                }

                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        }

      return response;
    } catch (err) {
      console.error("ChatRepository ~ chatUpdateMessage - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatPinConversation(req: any): Promise<any> {
    try {
      const { chatId, userID, type, socketUser } = req;

      if (socketUser?.uuid && userID !== socketUser.uuid) {
        throw new HttpException(
          403,
          "userID does not match authenticated user.",
        );
      }

      const chat = await ChatModel.findOne({
        chatId,
        "users.uuid": userID,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const update =
        type === "pin"
          ? {
              $addToSet: {
                "metaData.pinnedBy": {
                  uuid: userID,
                  pinnedAt: new Date(),
                },
              },
            }
          : {
              $pull: {
                "metaData.pinnedBy": {
                  uuid: userID,
                },
              },
            };

      const result = await ChatModel.findOneAndUpdate(
        { chatId, ...(socketUser?.uuid && { "users.uuid": socketUser.uuid }) },
        update,
        {
          new: true,
          runValidators: true,
          lean: false,
        },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (result) {
        const senderSocketID = await CommonHelper.getSession(userID);
        if (senderSocketID) {
          senderSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "chat-update",
                payload: { ...result.toObject(), mode: "chat-updated" },
              });
            }
          });
        }
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatPinConversation - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatPinMessage(req: any): Promise<any> {
    const { chatId, messageId, senderId, receiverId, type, socketUser } = req;
    const pinData = type && type === "unpin" ? "" : senderId;

    try {
      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const chat = await ChatModel.findOne({
        chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const newMessage = await MessageModel.findOneAndUpdate(
        { messageId, chatId, isDeleted: false },
        { $set: { isPinned: pinData } },
        { new: true },
      );
      const response = { newMessage };

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "message-pinned",
              payload: response,
            });
          }
        });
      }

      for (const rcId of validReceiverId) {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "message-pinned",
                payload: response,
              });
            }
          });
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatPinMessage - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatPinFolder(req: any): Promise<any> {
    const { folderId, senderId, receiverId, type, socketUser } = req;
    const pinData = type && type === "unpin" ? "" : senderId;

    try {
      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const folder = await FolderModel.findById(folderId).lean();
      if (!folder) {
        throw new HttpException(422, `Folder not found.`);
      }

      const chat = await ChatModel.findOne({
        chatId: folder.chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const newMessage = await FolderModel.findByIdAndUpdate(
        folderId,
        { $set: { isPinned: pinData } },
        { new: true },
      );
      const response = newMessage;

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "folder-updated",
              payload: response,
            });
          }
        });
      }

      for (const rcId of validReceiverId) {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "folder-updated",
                payload: response,
              });
            }
          });
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatPinFolderAttachment - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatPinFolderAttachment(req: any): Promise<any> {
    try {
      const { folderId, filename, senderId, receiverId, type, socketUser } =
        req;
      const pinData = type && type === "unpin" ? "" : senderId;

      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const selectedFolderId =
        typeof folderId === "string" ? folderId.trim() : folderId;
      const selectedFilename =
        typeof filename === "string" ? filename.trim() : "";
      if (!selectedFolderId) {
        throw new Error(`folderId is required.`);
      }
      if (!selectedFilename) {
        throw new Error(`filename is required.`);
      }

      const folder = await FolderModel.findById(selectedFolderId).lean();
      if (!folder) {
        throw new HttpException(422, `Incorrect folderId`);
      }

      const chat = await ChatModel.findOne({
        chatId: folder.chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Folder not found.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const updateResult = await FolderModel.updateOne(
        { _id: selectedFolderId },
        {
          $set: {
            "attachments.$[attachment].isPinned": pinData,
          },
        },
        {
          arrayFilters: [{ "attachment.filename": selectedFilename }],
        },
      );

      if (updateResult.matchedCount === 0) {
        throw new Error(`Folder not found.`);
      }

      if (updateResult.modifiedCount === 0) {
        const folderDoc = await FolderModel.findById(selectedFolderId)
          .select("attachments.filename")
          .lean();
        const isAttachmentPresent = (folderDoc?.attachments || []).some(
          (attachment: any) => attachment?.filename === selectedFilename,
        );

        if (!isAttachmentPresent) {
          throw new Error(`Folder or attachment not found.`);
        }
      }

      const newMessage = await FolderModel.findById(selectedFolderId).lean();
      const response = newMessage;

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "folder-updated",
              payload: response,
            });
          }
        });
      }

      for (const rcId of validReceiverId) {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "folder-updated",
                payload: response,
              });
            }
          });
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatPinFolderAttachment - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatPinNote(req: any): Promise<any> {
    try {
      const { noteId, senderId, receiverId, type, socketUser } = req;
      const pinData = type && type === "unpin" ? "" : senderId;

      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const note = await NoteModel.findById(noteId).lean();
      if (!note) {
        throw new HttpException(422, `Note not found.`);
      }

      const chat = await ChatModel.findOne({
        chatId: note.chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const newMessage = await NoteModel.findByIdAndUpdate(
        noteId,
        { $set: { isPinned: pinData } },
        { new: true },
      );
      const response = newMessage;

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "note-updated",
              payload: response,
            });
          }
        });
      }

      for (const rcId of validReceiverId) {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "note-updated",
                payload: response,
              });
            }
          });
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatPinFolderAttachment - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatReactOnMessage(req: any): Promise<any> {
    const { chatId, messageId, senderId, receiverId, reactions, socketUser } =
      req;

    try {
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);

      if (!authenticatedUserId || senderId !== authenticatedUserId) {
        throw new HttpException(403, "Access denied.");
      }

      await ChatRepository.assertChatUserAccess(chatId, authenticatedUserId);
      const chat = await ChatModel.findOne({
        chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const message = await MessageModel.findOneAndUpdate(
        { messageId, chatId, isDeleted: false },
        { $set: { reactions } },
        { lean: true, new: true },
      ).populate([{ path: "replyOf", strictPopulate: false }]);
      const response = message;

      if (message) {
        const lastMessage = await MessageModel.findOne(
          { chatId, isDeleted: false },
          { _id: 1 },
        ).sort({ createdAt: -1 });

        const result: any = await ChatModel.findOneAndUpdate(
          {
            chatId,
            ...(socketUser?.uuid && { "users.uuid": socketUser.uuid }),
          },
          {
            $set: { lastMessage: lastMessage?._id || null },
          },
          {
            new: true,
          },
        ).populate([
          {
            path: "lastMessage",
            select: "message attachments createdAt senderId",
          },
        ]);

        const senderSocketID = await CommonHelper.getSession(senderId);
        if (senderSocketID) {
          senderSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "message-updated",
                payload: response,
              });

              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "chat-update",
                payload: { ...result.toObject(), mode: "chat-updated" },
              });
            }
          });
        }

        for (const rcId of validReceiverId) {
          const receiverSocketID = await CommonHelper.getSession(rcId);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "message-updated",
                  payload: response,
                });

                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatReactOnMessage - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatCreateFolder(req: any): Promise<any> {
    try {
      const { chatId, creatorId, receiverId, folderName, socketUser } = req;
      const initiatorName = `${socketUser?.first_name} ${socketUser?.last_name}`;

      if (socketUser?.uuid && creatorId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "creatorId does not match authenticated user.",
        );
      }

      const chat = await ChatModel.findOne({
        chatId,
        "users.uuid": creatorId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const createdFolder = await FolderModel.create(req);

      const messagePayload = {
        chatId: chatId,
        message: [
          {
            type: "paragraph",
            children: [
              {
                text: `${initiatorName} added the folder: ${folderName}`,
              },
            ],
          },
        ],
        attachments: [],
        senderId: creatorId,
        messageType: "prompt",
        receiverId: validReceiverId,
        messageId: uuidv4(),
      };

      ChatRepository.chatSendMessage({ ...messagePayload, socketUser });

      const senderSocketID = await CommonHelper.getSession(creatorId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "folder-created",
              payload: createdFolder,
            });
          }
        });
      }

      validReceiverId.forEach(async (rcId: any) => {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "folder-created",
                payload: createdFolder,
              });
            }
          });
        }
      });

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatCreateFolder - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatDeleteFolder(req: any): Promise<any> {
    try {
      const { folderId, senderId, chatId, receiverId, socketUser } = req;
      const initiatorName = `${socketUser?.first_name} ${socketUser?.last_name}`;

      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const folder = await FolderModel.findById(folderId).lean();
      if (!folder) {
        throw new Error(`Folder not found.`);
      }

      const chat = await ChatModel.findOne({
        chatId: folder.chatId || chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const folderDeleted = await FolderModel.findByIdAndDelete(folderId);

      const messagePayload = {
        chatId: chatId,
        message: [
          {
            type: "paragraph",
            children: [
              {
                text: `${initiatorName} deleted the folder: ${folderDeleted?.folderName}`,
              },
            ],
          },
        ],
        attachments: [],
        senderId: senderId,
        messageType: "prompt",
        receiverId: validReceiverId,
        messageId: uuidv4(),
      };

      ChatRepository.chatSendMessage({ ...messagePayload, socketUser });

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "folder-deleted",
              payload: folderDeleted,
            });
          }
        });
      }

      validReceiverId.forEach(async (rcId: any) => {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "folder-deleted",
                payload: folderDeleted,
              });
            }
          });
        }
      });

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatDeleteFolder - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUpdateFolder(req: any): Promise<any> {
    try {
      const {
        folderId = "",
        messageId = "",
        filename = "",
        operationType = "insert",
        receiverId = [],
        senderId = "",
      } = req;
      const selectedFilenameInput =
        typeof filename === "string" ? filename.trim() : "";
      if (!selectedFilenameInput) {
        throw new Error(`filename is required.`);
      }

      const folder = await FolderModel.findById(folderId).lean();
      if (!folder) {
        throw new Error(`Folder not found.`);
      }

      const chat = await ChatModel.findOne({
        chatId: folder.chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const message = await MessageModel.findOne({ messageId })
        .select("attachments")
        .lean();
      if (!message) {
        throw new Error(`Invalid attachment.`);
      }

      const files = Array.isArray((message as any)?.attachments)
        ? (message as any).attachments
        : [];
      const selectedAttachment =
        files.find((file: any) =>
          [
            file?.filename,
            file?.serverFileName,
            file?.fileName,
            file?.name,
          ].some(
            (value) =>
              typeof value === "string" && value === selectedFilenameInput,
          ),
        ) || null;

      if (!selectedAttachment) {
        throw new Error(`Attachment not found in message.`);
      }

      const normalizedFilename =
        selectedAttachment?.filename ||
        selectedAttachment?.serverFileName ||
        selectedAttachment?.fileName ||
        selectedAttachment?.name ||
        "";
      if (!normalizedFilename) {
        throw new Error(`Selected attachment does not have a valid filename.`);
      }

      const attachmentPayload = {
        messageId,
        name:
          selectedAttachment?.name ||
          selectedAttachment?.fileName ||
          normalizedFilename,
        filename: normalizedFilename,
        type: selectedAttachment?.type || "",
        size: Number(selectedAttachment?.size || 0),
        isPinned: "",
      };

      let updatedData: any = null;
      if (operationType === "insert") {
        updatedData = await FolderModel.findOneAndUpdate(
          {
            _id: folderId,
            attachments: {
              $not: {
                $elemMatch: {
                  messageId,
                  filename: normalizedFilename,
                },
              },
            },
          },
          {
            $push: {
              attachments: attachmentPayload,
            },
          },
          { new: true, lean: true },
        );

        if (!updatedData) {
          updatedData = await FolderModel.findById(folderId).lean();
        }
      } else {
        updatedData = await FolderModel.findByIdAndUpdate(
          folderId,
          {
            $pull: {
              attachments: {
                messageId,
                filename: normalizedFilename,
              },
            },
          },
          { new: true, lean: true },
        );
      }

      if (!updatedData) {
        throw new Error(`Folder not found`);
      }

      const folderUpdated = {
        ...updatedData,
        operationType,
      };

      validReceiverId.forEach(async (rcId: any) => {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "folder-updated",
                payload: folderUpdated,
              });
            }
          });
        }
      });

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatUpdateFolder - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatGetFolderById(req: any): Promise<any> {
    try {
      const { senderId, chatId, socketUser } = req;

      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      if (socketUser?.uuid) {
        await ChatRepository.assertChatUserAccess(chatId, socketUser.uuid);
      }

      const folders = await FolderModel.find({ chatId }).lean();

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "folder-list",
              payload: { folders, chatId },
            });
          }
        });
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatGetFolderById - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatCreateNote(req: any): Promise<any> {
    try {
      const { chatId, creatorId, receiverId, title, socketUser } = req;
      const initiatorName = `${socketUser?.first_name} ${socketUser?.last_name}`;

      if (socketUser?.uuid && creatorId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "creatorId does not match authenticated user.",
        );
      }

      const chat = await ChatModel.findOne({
        chatId,
        "users.uuid": creatorId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const createdNote = await NoteModel.create(req);

      const messagePayload = {
        chatId: chatId,
        message: [
          {
            type: "paragraph",
            children: [
              {
                text: `${initiatorName} created the note: ${title}`,
              },
            ],
          },
        ],
        attachments: [],
        senderId: creatorId,
        messageType: "prompt",
        receiverId: validReceiverId,
        messageId: uuidv4(),
      };

      ChatRepository.chatSendMessage({ ...messagePayload, socketUser });

      const senderSocketID = await CommonHelper.getSession(creatorId);

      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "note-created",
              payload: createdNote,
            });
          }
        });
      }

      validReceiverId.forEach(async (rcId: any) => {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "note-created",
                payload: createdNote,
              });
            }
          });
        }
      });

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatCreateNote - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatDeleteNote(req: any): Promise<any> {
    try {
      const { noteId, senderId, receiverId, chatId, socketUser } = req;
      const initiatorName = `${socketUser?.first_name} ${socketUser?.last_name}`;

      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const note = await NoteModel.findById(noteId).lean();
      if (!note) {
        throw new Error(`Note not found.`);
      }

      const chat = await ChatModel.findOne({
        chatId: note.chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const noteDeleted = await NoteModel.findByIdAndDelete(noteId);

      const messagePayload = {
        chatId: chatId,
        message: [
          {
            type: "paragraph",
            children: [
              {
                text: `${initiatorName} deleted the note: ${noteDeleted?.title}`,
              },
            ],
          },
        ],
        attachments: [],
        senderId: senderId,
        messageType: "prompt",
        receiverId: validReceiverId,
        messageId: uuidv4(),
      };

      ChatRepository.chatSendMessage({ ...messagePayload, socketUser });

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "note-deleted",
              payload: noteDeleted,
            });
          }
        });
      }

      validReceiverId.forEach(async (rcId: any) => {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "note-deleted",
                payload: noteDeleted,
              });
            }
          });
        }
      });

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatDeleteNote - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUpdateNote(req: any): Promise<any> {
    const { noteId, senderId, receiverId, noteData, title, socketUser } = req;

    try {
      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const note = await NoteModel.findById(noteId).lean();
      if (!note) {
        throw new Error(`Note not found.`);
      }

      const chat = await ChatModel.findOne({
        chatId: note.chatId,
        "users.uuid": senderId,
        isDeleted: false,
      }).lean();
      if (!chat) {
        throw new HttpException(403, `Access denied.`);
      }

      const chatUserIds = new Set(chat.users?.map((user: any) => user.uuid));
      const validReceiverId = Array.isArray(receiverId)
        ? receiverId.filter((id: string) => chatUserIds.has(id))
        : [];

      const updatedData = await NoteModel.findByIdAndUpdate(
        noteId,
        { noteData, title },
        { new: true },
      );

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "note-updated",
              payload: updatedData,
            });
          }
        });
      }

      validReceiverId.forEach(async (rcId: any) => {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "note-updated",
                payload: updatedData,
              });
            }
          });
        }
      });

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatUpdateNote - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatGetNoteById(req: any): Promise<any> {
    try {
      const { senderId, chatId, socketUser } = req;

      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      if (socketUser?.uuid) {
        await ChatRepository.assertChatUserAccess(chatId, socketUser.uuid);
      }

      const notes = await NoteModel.find({ chatId });

      const senderSocketID = await CommonHelper.getSession(senderId);
      if (senderSocketID) {
        senderSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "note-list",
              payload: { notes, chatId },
            });
          }
        });
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatGetNoteById - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMakeCall(req: any): Promise<any> {
    const {
      chatId,
      companyUuid,
      callType = "video",
      siteId,
      senderId,
      receiverId,
      messageId,
      users,
      sessionId,
      socketUser,
    } = req;

    try {
      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const call = await CallModel.create({
        chatId,
        companyUuid,
        callType,
        callStatus: "ringing",
        siteId,
        messageId,
      });

      const messagePayload = {
        messageId,
        chatId,
        senderId,
        receiverId,
        messageType: "alert",
        alertContent: {
          mode: "call",
          ...call,
          sessionId,
        },
        message: "",
      };

      const newMessage = await this.storeMessageToDB(messagePayload);

      for (const rcId of users) {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "incoming-call",
                payload: {
                  ...call,
                  siteId,
                  senderId,
                  receiverId,
                  users,
                  sessionId,
                },
              });

              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "get-message",
                payload: newMessage?.message,
              });
            }
          });
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMakeCall - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUpdateCall(req: any): Promise<any> {
    const {
      callId,
      callStatus,
      callType = "video",
      chatId,
      senderId,
      receiverId,
      users,
      sessionId,
      messageId,
      message,
      socketUser,
    } = req;

    try {
      if (socketUser?.uuid && senderId !== socketUser.uuid) {
        throw new HttpException(
          403,
          "senderId does not match authenticated user.",
        );
      }

      const call = await CallModel.findByIdAndUpdate(
        callId,
        { callStatus },
        { new: true, lean: true },
      );

      const messagePayload = {
        messageId,
        message,
        chatId,
        senderId,
        receiverId,
        messageType: "alert",
        alertContent: {
          mode: "call",
          ...call,
          callType,
          callId,
          sessionId,
          callStatus,
        },
        fromCall: true,
        socketUser: { uuid: senderId },
      };

      await this.chatUpdateMessage(messagePayload);

      for (const rcId of users) {
        const receiverSocketID = await CommonHelper.getSession(rcId);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "call-update",
                payload: {
                  ...call,
                  callStatus,
                  chatId,
                  senderId,
                  receiverId,
                  users,
                  callType,
                  callId,
                  sessionId,
                },
              });
            }
          });
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatUpdateCall - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async storeMessageToDB(
    payload: Record<string, any>,
  ): Promise<any> {
    const chatId = payload?.chatId;
    if (!chatId) return;

    try {
      delete payload?.callMetaData;
      delete payload?.createdAt;
      delete payload?.updatedAt;
      ChatRepository.assertNonEmptyMessagePayload(payload);
      ChatRepository.assertMessagePayloadSize(payload?.message);

      const messageId = String(payload?.messageId || "").trim();

      if (!messageId) {
        throw new HttpException(422, `messageId is required.`);
      }

      payload.messageId = messageId;

      const existingMessage = await MessageModel.exists({
        messageId,
      });

      if (existingMessage) {
        throw new HttpException(409, `Duplicate messageId.`);
      }

      if (payload.parentMsgId) {
        const parentMessage = await MessageModel.exists({
          messageId: payload.parentMsgId,
          chatId,
          isDeleted: false,
        });

        if (!parentMessage) {
          throw new HttpException(403, `Access denied.`);
        }
      }

      let message: any = await MessageModel.create({
        ...payload,
        isReplied: false,
      });

      if (payload.parentMsgId) {
        await MessageModel.findOneAndUpdate(
          { messageId: payload.parentMsgId, chatId },
          {
            threadId: payload.threadId,
            isParentThread: true,
            $inc: { threadReplyCount: 1 },
          },
        );
      }

      const chatUpdatePayload: Record<string, any> = {
        $set: { isHidden: [] },
      };

      const skipChatIncrement =
        message?.messageType === "meet" ||
        (message?.messageType === "prompt" &&
          message?.meetLogId &&
          !message?.isParentThread);

      if (!skipChatIncrement) {
        chatUpdatePayload.$set.lastMessage = message?._id;
        chatUpdatePayload.$inc = { "users.$[u].unreadMsg": 1 };
      }

      const chatUpdateOptions: Record<string, any> = {
        new: true,
        multi: true,
      };

      if (!skipChatIncrement) {
        chatUpdateOptions.arrayFilters = [
          { "u.uuid": { $in: payload.receiverId || [] } },
        ];
      }

      const chatObj = await ChatModel.findOneAndUpdate(
        { chatId },
        chatUpdatePayload,
        chatUpdateOptions,
      ).lean();

      if (message?.replyOf) {
        await MessageModel.findByIdAndUpdate(message?.replyOf, {
          isReplied: payload?.isReplied,
        });
      }

      message = await MessageModel.findById(message?._id).populate([
        { path: "replyOf", strictPopulate: false },
      ]);
      return { message, chat: chatObj };
    } catch (err) {
      console.error("ChatRepository ~ storeMessageToDB - err:", err);
      if ((err as any)?.code === 11000) {
        throw new HttpException(409, `Duplicate messageId.`);
      }

      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async sendInvite(
    request: CreateRequest,
    userData: any,
    groupId?: string,
  ): Promise<any> {
    // try {
    //   const user: any = await UserInfo.findOne({
    //     where: { email: request?.email, tenant_uuid: userData?.tenant_uuid },
    //     attributes: [
    //       "uuid",
    //       "tenant_uuid",
    //       "agency_id",
    //       "roles",
    //       "first_name",
    //       "last_name",
    //       "email",
    //       "phone",
    //       "caller_id",
    //       [col("user_info.domain"), "domain"],
    //       [col("user_info.extension"), "extension"],
    //       [col("user_info.role_id"), "role_id"],
    //     ],
    //     include: [
    //       {
    //         model: User,
    //         as: "user_info",
    //         attributes: [],
    //         required: true,
    //       },
    //     ],
    //   });

    //   if (!user) {
    //     throw new HttpException(
    //       422,
    //       `This user has not available on chat portal`,
    //     );
    //   }

    //   let skipNextStep = false;
    //   let chatId;
    //   let message;

    //   if (!groupId) {
    //     message = "Invitation already sent to this user";
    //     chatId = await CommonHelper.generateChatId([
    //       user?.uuid,
    //       userData?.uuid,
    //     ]);
    //     const chatExists = await ChatModel.exists({ chatId });
    //     skipNextStep = !!chatExists;
    //   } else {
    //     chatId = groupId;
    //   }

    //   if (!skipNextStep) {
    //     message = "Invitation sent successfully";

    //     const agency = await Agency.findOne({
    //       where: { agency_id: { [Op.in]: [user?.agency_id] } },
    //       attributes: ["agency_id", "agency_name"],
    //     });
    //     const reqUserAgency = await Agency.findOne({
    //       where: { agency_id: { [Op.in]: [userData?.agency_id] } },
    //       attributes: ["agency_id", "agency_name"],
    //     });

    //     const invite = await ChatRequest.findOneAndUpdate(
    //       {
    //         $or: [
    //           { fromUUID: userData.uuid, toUUID: user?.uuid },
    //           { fromUUID: user?.uuid, toUUID: userData.uuid },
    //         ],
    //         status: {
    //           $in: [ChatRequestEnum.Accepted, ChatRequestEnum.Pending],
    //         },
    //       },
    //       {
    //         to: user?.email,
    //         from: userData?.email,
    //         fromUUID: userData?.uuid,
    //         toUUID: user?.uuid,
    //         companyId: userData?.tenant_uuid,
    //         invitedAgencyId: user?.agency_id || user?.agency_id,
    //         invitedByAgencyId: userData?.agency_id || userData.agency_id,
    //       },
    //       { new: true, upsert: true, lean: true },
    //     );

    //     const users = [
    //       {
    //         uuid: userData.uuid,
    //         email: userData.email,
    //         name: `${userData.first_name} ${userData.last_name || ""}`,
    //         extension: userData.extension,
    //         agencyName: reqUserAgency.agency_name,
    //         agencyId: reqUserAgency.agency_id,
    //         requestedBy: "",
    //         // inviteStatus: ChatRequestEnum.Pending,
    //         // invite: invite?._id
    //       },
    //       {
    //         uuid: user?.uuid,
    //         email: user?.email,
    //         name: `${user?.first_name} ${user?.last_name || ""}`,
    //         extension: user?.extension,
    //         agencyName: agency?.agency_name,
    //         agencyId: agency?.agency_id,
    //         requestedBy: userData?.uuid,
    //         inviteStatus: invite?.status,
    //         invite: invite?._id,
    //       },
    //     ];

    //     chatId = groupId
    //       ? groupId
    //       : await CommonHelper.generateChatId([user?.uuid, userData?.uuid]);

    //     let chat = groupId
    //       ? await this.chatUpdate(user?.uuid, invite, groupId)
    //       : await this.chatCreate({
    //           admins: [userData?.uuid],
    //           chatId: chatId,
    //           company_uuid: userData?.tenant_uuid,
    //           isGroupChat: false,
    //           name: "",
    //           description: "",
    //           users,
    //         });

    //     const activity = await ChatActivities.create({
    //       fromUUID: userData.uuid,
    //       toUUID: user.uuid,
    //       activity: invite,
    //       chatId: chat?.chatId,
    //       companyId: userData?.tenant_uuid,
    //       type: ChatActivity.REQUEST,
    //     });

    //     /**Push Notification */
    //     const body = {
    //       senderId: userData.uuid,
    //       message: [
    //         {
    //           children: [
    //             {
    //               text: "Received new Request",
    //             },
    //           ],
    //         },
    //       ],
    //     };

    //     CommonHelper.notifyViaPush(
    //       user.uuid,
    //       chat?.chatId,
    //       "normal",
    //       null,
    //       body,
    //     );
    //     /**Push Notification */

    //     await CommonHelper.notifyViaEvent(
    //       "activity-append",
    //       activity,
    //       user?.uuid,
    //     );
    //     await CommonHelper.notifyViaEvent(
    //       "activity-append",
    //       activity,
    //       userData?.uuid,
    //     );
    //     CommonHelper.notifyActivityCount(user.uuid);

    //     let notificationPayloadData: any = {
    //       type: "connect_invitation",
    //       email_notification: {
    //         subject: `You've been invited to Nextere Connect`,
    //         body: "CONNECT_INVITATION_NOTIFICATION",
    //         template: true,
    //         data: {
    //           site_url: secret.SITE_URL,
    //           invited_to_name: `${user?.first_name} ${user?.last_name || ""}`,
    //           invited_by_name: `${userData.first_name} ${userData.last_name || ""}`,
    //           invited_by_agency_name: reqUserAgency.agency_name,
    //           invitation_link: secret.SITE_URL,
    //           invited_by_email: userData.email,
    //         },
    //       },
    //       socket_notification: null,
    //       sms_notification: null,
    //     };

    //     const requestPayload = {
    //       email: user?.email,
    //       phone: null,
    //     };

    //     NotificationController.sendNotification(
    //       notificationPayloadData,
    //       null,
    //       requestPayload,
    //     );
    //   }

    //   return {
    //     chatId,
    //     message,
    //   };
    // } catch (err) {
    //   console.error("ChatRepository ~ sendInvite - err:", err);
    //   ChatRepository.throwRepositoryError(err);
    // }

    return;
  }

  public static async sendNotification(
    requestedData: any,
    userUuid: string | null,
    request: any = null,
  ): Promise<any> {
    try {
      let user: any = null;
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
        ChatRepository.throwRepositoryError(error);
      } else {
        throw new HttpException(
          422,
          `Internal server error: ${this.getErrorMessage(error)}`,
        );
      }
    }
  }

  public static async chatUpdate(
    userId: string,
    invite: any,
    groupId: string,
  ): Promise<object> {
    try {
      const channel: any = await ChatModel.findOneAndUpdate(
        { _id: groupId, users: { $elemMatch: { uuid: String(userId) } } },
        {
          "users.$.inviteStatus": invite?.status,
          "users.$.invite": invite?._id,
        },
        { new: true, lean: true },
      );

      return channel;
    } catch (err) {
      console.error("ChatRepository ~ chatUpdate - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async createChannel(
    request: ICreateChannel,
    userData: any,
  ): Promise<any> {
    try {
      for (const user of request.users) {
        user.requestedBy = userData.uuid;
      }

      const reqUserAgency = await Agency.findOne({
        where: { agency_id: { [Op.in]: [userData?.agency_id] } },
        attributes: ["agency_id", "agency_name"],
      });

      request.users.push({
        uuid: userData?.uuid,
        email: userData?.email,
        name: `${userData?.first_name} ${userData?.last_name || ""}`,
        extension: userData?.extension,
        agencyName: reqUserAgency?.agency_name,
        agencyId: reqUserAgency?.agency_id,
        requestedBy: "",
      });

      const channel = await this.chatCreate({
        ...request,
        admins: [userData.uuid],
        isGroupChat: true,
        groupType: "CHANNEL",
      });

      const messagePayload = {
        chatId: channel.chatId,
        message: [
          {
            type: "paragraph",
            children: [
              {
                text: `${userData?.first_name} ${userData?.last_name || ""} created the channel`,
              },
            ],
          },
        ],
        attachments: [],
        senderId: userData?.uuid,
        messageType: "prompt",
        receiverId: [],
        messageId: uuidv4(),
      };

      await ChatRepository.chatSendMessage({ ...messagePayload });

      let usersToInvite: Array<any>;
      if (["FMO", "InvitedAgency", "Agency"].includes(userData.roles)) {
        usersToInvite = request.users.filter(
          (u) => u?.agencyId != userData.agency_id,
        );
      } else {
        usersToInvite = request.users.filter(
          (u) => u?.agencyId != userData.agency_id,
        );
      }

      for (const user of usersToInvite) {
        if (user.email == userData.email) return;
        await this.sendInvite({ email: user.email }, userData, channel?._id);
      }

      const result = await ChatModel.findOne({
        chatId: channel?.chatId,
      }).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);
      if (result) {
        for (const rcId of result.users) {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        }
      }

      return {
        invite: true,
        chatId: channel?.chatId,
      };
    } catch (err) {
      console.error("ChatRepository ~ createChannel - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  // public static async updateChannel(
  //   request: ICreateChannel,
  //   userData,
  // ): Promise<boolean> {
  //   try {
  //     const queryResult = await ChatModel.findOneAndUpdate(
  //       { chatId: request?.chatId },
  //       {
  //         name: request?.name || "",
  //         description: request?.description || "",
  //         permissions: request?.permissions,
  //         privacy_settings: request?.privacy_settings || "private",
  //       },
  //     );

  //     if (queryResult) {
  //       const result = await ChatModel.findOne({
  //         chatId: request?.chatId,
  //       }).populate([{ path: "lastMessage", select: "message attachments createdAt senderId" }]);
  //       if (result) {
  //         for (const rcId of result.users) {
  //           const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
  //           if (receiverSocketID) {
  //             receiverSocketID?.forEach((socket:any) => {
  //               if (socket?.socketId.length > 0) {
  //                 NatsController.publishEvent("socket.emitSocketId", {
  //                   socketId: socket?.socketId,
  //                   emitter: "chat-update",
  //                   payload: { ...result.toObject(), mode: "chat-updated" },
  //                 });
  //               }
  //             });
  //           }
  //         }
  //       }

  //       return true;
  //     } else {
  //       throw new HttpException(422, `Incorrect chatId`);
  //     }
  //   } catch (err) {
  //     console.error("ChatRepository ~ updateChannel - err:", err);
  //     ChatRepository.throwRepositoryError(err);
  //   }
  // }

  public static async updateChannel(request: ICreateChannel): Promise<boolean> {
    try {
      const result = await ChatModel.findOneAndUpdate(
        { chatId: request.chatId },
        {
          name: request.name ?? "",
          description: request.description ?? "",
          permissions: request.permissions,
          privacy_settings: request.privacy_settings ?? "private",
        },
        { new: true },
      ).populate({
        path: "lastMessage",
        select: "message attachments createdAt senderId",
      });

      if (result) {
        for (const rcId of result.users) {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        }

        return true;
      } else {
        throw new HttpException(422, `Incorrect chatId`);
      }
    } catch (err: any) {
      console.error("ChatRepository ~ updateChannel - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async deleteChannel(request: IDeleteChannel): Promise<boolean> {
    try {
      const { chatId, userID, socketUser } = request;

      if (socketUser?.uuid && userID !== socketUser.uuid) {
        throw new HttpException(
          403,
          "userID does not match authenticated user.",
        );
      }

      if (socketUser?.uuid) {
        await ChatRepository.assertChatUserAccess(chatId, socketUser.uuid);
      }

      const queryResult = await ChatModel.findOneAndUpdate(
        { chatId, admins: userID },
        {
          $set: { isDeleted: true },
        },
        {
          new: true,
        },
      );

      if (queryResult) {
        for (const rcId of queryResult.users) {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...queryResult.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        }

        return true;
      } else {
        throw new HttpException(422, `Incorrect chatId or access denied.`);
      }
    } catch (err) {
      console.error("ChatRepository ~ updateChannel - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async acceptOrRejectInvite(
    request: StatusUpdate,
    userData: any,
  ): Promise<boolean> {
    try {
      const invite = await ChatRequest.findOneAndUpdate(
        {
          _id: new Types.ObjectId(request.inviteId),
          status: ChatRequestEnum.Pending,
          toUUID: userData?.uuid,
        },
        { status: request.status },
        { new: true, lean: true },
      );

      if (!invite) {
        throw new HttpException(422, `Something went wrong`);
      }
      let chats: any = await ChatModel.find({
        users: { $elemMatch: { invite: String(invite?._id) } },
      });

      for (let chat of chats) {
        let updatedChat: any;
        if (request.status == ChatRequestEnum.Accepted) {
          updatedChat = await ChatModel.findOneAndUpdate(
            {
              _id: chat._id,
              users: { $elemMatch: { invite: String(invite?._id) } },
            },
            { $set: { "users.$.inviteStatus": request.status } },
            { new: true, lean: true },
          );

          if (updatedChat?.groupType === "CHANNEL") {
            const receiverId = updatedChat?.users
              ?.filter((u: any) => u.uuid !== invite?.toUUID)
              ?.map((u: any) => u.uuid);
            const updatedUser = updatedChat?.users?.find(
              (u: any) => u.invite === String(invite?._id),
            );

            const messagePayload = {
              chatId: updatedChat.chatId,
              message: [
                {
                  type: "paragraph",
                  children: [
                    {
                      text: `${updatedUser?.name || "Invited user"} joined the channel`,
                    },
                  ],
                },
              ],
              attachments: [],
              senderId: updatedUser?.uuid,
              messageType: "prompt",
              receiverId: receiverId,
              messageId: uuidv4(),
            };

            await ChatRepository.chatSendMessage({ ...messagePayload });
          }
        } else {
          updatedChat = chat.isGroupChat
            ? await ChatModel.findOneAndUpdate(
                { _id: chat?._id },
                { $pull: { users: { invite: String(invite?._id) } } },
                { new: true, lean: true },
              )
            : await ChatModel.findOneAndDelete({ _id: chat?._id });
        }

        const activity = await ChatActivities.create({
          fromUUID: userData.uuid,
          toUUID: invite.fromUUID,
          activity: invite,
          companyId: userData?.tenant_uuid,
          chatId: chat?.chatId,
          type: ChatActivity.REQUEST,
        });

        await CommonHelper.notifyViaEvent(
          `activity-append`,
          activity,
          invite?.fromUUID,
        );
        await CommonHelper.notifyViaEvent(
          `activity-append`,
          activity,
          invite?.toUUID,
        );
        CommonHelper.notifyActivityCount(invite.fromUUID);

        if (!chat.isGroupChat) {
          await CommonHelper.notifyViaEvent(
            "chat-update",
            { mode: `chat_${request.status.toLowerCase()}`, chat: updatedChat },
            invite?.fromUUID,
          );
        }

        if (chat.isGroupChat) {
          const result = await ChatModel.findOne({
            chatId: chat?.chatId,
          }).populate([
            {
              path: "lastMessage",
              select: "message attachments createdAt senderId",
            },
          ]);
          if (result) {
            for (const rcId of result.users) {
              const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
              if (receiverSocketID) {
                receiverSocketID?.forEach((socket: any) => {
                  if (socket?.socketId.length > 0) {
                    NatsController.publishEvent("socket.emitSocketId", {
                      socketId: socket?.socketId,
                      emitter: "chat-update",
                      payload: { ...result.toObject(), mode: "chat-updated" },
                    });
                  }
                });
              }
            }
          }
        }

        await CommonHelper.notifyViaEvent(
          "chat-update",
          { mode: `chat_${request.status.toLowerCase()}`, chat: updatedChat },
          invite?.toUUID,
        );
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ acceptOrRejectInvite - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async activityList(request: any): Promise<any> {
    try {
      const { userID: userId, socketId } = request;
      const sort: Sort = {
        key: request?.sort?.key ?? "createdAt",
        desc: request?.sort?.desc ?? true,
      };
      const page = ChatRepository.getValidPage(request.page);
      const limit = +request.limit || 10;
      const sortBy = sort?.key ?? "createdAt";
      const sortOrder = sort?.desc ? "DESC" : "ASC";
      const sortObj: Record<string, 1 | -1> = {
        [sortBy]: sortOrder === "ASC" ? 1 : -1,
      };

      const query = {
        ...(request?.type &&
          request?.type != ChatActivity.ALL && {
            type: request?.type?.toUpperCase(),
          }),
        $or: [
          // { fromUUID: userId },
          { toUUID: userId },
        ],
      };

      const activityList = await ChatActivities.find(
        query,
        { __v: 0 },
        { lean: true },
      )
        .skip((page - 1) * limit)
        .limit(limit)
        .sort(sortObj);
      const totalItems = await ChatActivities.countDocuments(query);
      const totalPages = Math.ceil(totalItems / limit);

      const response = {
        limit,
        currentPage: page,
        totalItems,
        totalPages,
        type: request?.type?.toUpperCase(),
        rows: activityList,
      };

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter: "chat-activity",
        payload: response,
      });

      return response;
    } catch (err) {
      console.error("ChatRepository ~ activityList - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async activityCount(request: any): Promise<any> {
    try {
      const { userID: userId, socketId } = request;

      const unreadByType = await ChatActivities.aggregate([
        { $match: { toUUID: userId, unread: true } },
        { $group: { _id: "$type", count: { $sum: 1 } } },
      ]);

      const response: any = {
        all: 0,
        mention: 0,
        request: 0,
        meeting: 0,
      };

      for (const item of unreadByType) {
        const key = item._id.toLowerCase();
        if (response.hasOwnProperty(key)) {
          response[key] = item.count;
          response.all += item.count;
        }
      }

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter: "activity-count",
        payload: response,
      });

      return response;
    } catch (err) {
      console.error("ChatRepository ~ activityCount - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatAttachments(request: any) {
    try {
      const { chatId, userID, socketUser } = request;
      const authenticatedUserId =
        ChatRepository.getAuthenticatedUserId(request);

      if (!authenticatedUserId || userID !== authenticatedUserId) {
        throw new HttpException(403, "Access denied.");
      }

      if (chatId) {
        await ChatRepository.assertChatUserAccess(chatId, authenticatedUserId);
      }

      const mapFileType: any = {
        word: "doc|msword|wordprocessingml",
        excel: "excel|spreadsheetml|csv",
        powerpoint: "powerpoint|presentationml",
        pdf: "pdf",
        image: "image",
        video: "video",
        audio: "audio",
      };

      const limit = request.limit || 500;
      const page = ChatRepository.getValidPage(request.page);
      const fileType = mapFileType[request.fileType];
      const mimeRegex = fileType
        ? new RegExp(`^(${fileType})\\/|${fileType}`, "i")
        : undefined;
      const attachmentQuery = {
        attachments: {
          $exists: true,
          $not: { $size: 0 },
          ...(request.fileType &&
            mimeRegex && {
              $elemMatch: { type: { $regex: mimeRegex } },
            }),
        },
      };
      const linkQuery = { "message.children.type": "link" };
      const contentQuery = request.fileType
        ? attachmentQuery
        : { $or: [attachmentQuery, linkQuery] };

      const query = {
        isDeleted: false,
        isHidden: { $ne: userID },
        $and: [
          contentQuery,
          {
            $or: [{ senderId: userID }, { receiverId: { $in: [userID] } }],
          },
        ],
        ...(chatId && { chatId }),
      };

      // const msg = await MessageModel.find(query).skip((page - 1) * limit).limit(limit).sort({ 'createdAt': -1 });
      const msg = await MessageModel.aggregate([
        { $match: query },
        { $sort: { createdAt: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        {
          $lookup: {
            from: "user_sessions",
            localField: "senderId",
            foreignField: "userUuid",
            as: "sender",
          },
        },
        {
          $unwind: {
            path: "$sender",
            preserveNullAndEmptyArrays: true,
          },
        },
        // 🔥 FILTER ATTACHMENTS HERE
        ...(request.fileType && mimeRegex
          ? [
              {
                $addFields: {
                  attachments: {
                    $filter: {
                      input: "$attachments",
                      as: "file",
                      cond: {
                        $regexMatch: {
                          input: "$$file.type",
                          regex: mimeRegex,
                        },
                      },
                    },
                  },
                },
              },
            ]
          : []),
        {
          $project: {
            attachments: 1,
            message: 1,
            messageId: 1,
            senderId: 1,
            createdAt: 1,
            crm_uuid: "$sender.crm_uuid",
            senderName: "$sender.fullName",
            senderEmail: "$sender.email",
          },
        },
      ]);

      const totalItems = await MessageModel.countDocuments(query);

      return {
        limit,
        currentPage: page,
        totalItems: totalItems,
        totalPages: Math.ceil(totalItems / limit),
        rows: msg,
      };
    } catch (err) {
      console.error("ChatRepository ~ chatAttachments - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatRecordings(request: any, userData: any) {
    try {
      const limit = request.limit || 50;
      const page = ChatRepository.getValidPage(request.page);
      const query = {
        attachments: { $exists: true },
        messageType: "recording",
        $or: [
          { senderId: userData.uuid },
          { receiverId: { $in: [userData.uuid] } },
        ],
        isDeleted: false,
      };

      const msg = await MessageModel.find(query)
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ createdAt: -1 });
      const totalItems = await MessageModel.countDocuments(query);

      return {
        limit,
        currentPage: page,
        totalItems: totalItems,
        totalPages: Math.ceil(totalItems / limit),
        rows: msg,
      };
    } catch (err) {
      console.error("ChatRepository ~ chatRecordings - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatSearchMessage(req: any) {
    const { chatId, keyword, socketId, userID, socketUser } = req;
    const page = ChatRepository.getValidPage(req.page);
    const limit = 30;
    let response: any = { chats: [], chatId };

    try {
      const authenticatedUserId = ChatRepository.getAuthenticatedUserId(req);

      if (!authenticatedUserId || userID !== authenticatedUserId) {
        throw new HttpException(403, "Access denied.");
      }

      await ChatRepository.assertChatUserAccess(chatId, authenticatedUserId);

      const chats: any = await MessageModel.find({
        chatId: chatId,
        parentMsgId: { $in: [null, ""] },
        isDeleted: false,
        isHidden: { $nin: [userID] },
        message: {
          $elemMatch: {
            children: {
              $elemMatch: {
                text: { $regex: keyword, $options: "i" }, // case-insensitive search
              },
            },
          },
        },
      })
        .skip((page - 1) * limit || 0)
        .sort({ createdAt: 1 })
        .limit(limit)
        .populate([{ path: "replyOf", strictPopulate: false }]);

      if (chats?.length > 0) {
        response.chats = [...chats];
      }

      return response;
    } catch (err) {
      console.error("ChatRepository ~ chatSearchMessage ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetInitiateLegacy(req: any) {
    try {
      const { chatId, userID, callType = "video", socketUser } = req;
      const initiatorName = `${socketUser?.first_name} ${socketUser?.last_name}`;
      let receiverId: any = [];

      const updateResult = await ChatModel.findOneAndUpdate(
        { chatId, "users.isGuest": false },
        { $set: { "users.$[user].callStatus": "invited" } },
        {
          new: true,
          arrayFilters: [{ "user.isGuest": false }],
        },
      );

      if (updateResult) {
        receiverId = updateResult?.users
          ?.filter(
            (u) =>
              u.uuid !== userID && u.inviteStatus !== "PENDING" && !u.isGuest,
          )
          ?.map((u) => u.uuid);
      }

      const result = await ChatModel.findOneAndUpdate(
        { chatId, "users.uuid": userID },
        {
          $set: {
            "meetMetadata.onCall": false,
            "meetMetadata.startedAt": new Date(),
            "meetMetadata.startedBy": userID,
            "meetMetadata.callType": callType,
          },
        },
        { new: true },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (result) {
        result.users.forEach(async (rcId) => {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        });

        const messagePayload = {
          chatId: chatId,
          message: [
            {
              type: "paragraph",
              children: [
                {
                  text: `${initiatorName} has started a call`,
                },
              ],
            },
          ],
          attachments: [],
          senderId: userID,
          messageType: "prompt",
          receiverId: receiverId,
          messageId: uuidv4(),
        };

        this.chatSendMessage({
          ...messagePayload,
          messageType: "meet",
          callType,
        });

        await sleep(1000);

        const meetlogResult = await MeetLogModel.findOne({
          chatId,
          isActive: true,
        });

        if (meetlogResult) {
          const callMessagePayload = {
            chatId: chatId,
            message: [
              {
                type: "paragraph",
                children: [
                  {
                    text: `Call Logs`,
                  },
                ],
              },
            ],
            attachments: [],
            senderId: userID,
            messageType: "prompt",
            receiverId: receiverId,
            messageId: uuidv4(),
          };

          const callResult = await this.chatSendMessage({
            ...callMessagePayload,
            meetLogId: meetlogResult._id,
            isParentThread: true,
          });

          this.chatSendMessage({
            ...messagePayload,
            meetLogId: meetlogResult._id,
            parentMsgId: callResult?.message?.messageId,
          });
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMeetInitiate ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetInitiate(req: any) {
    try {
      const { chatId, userID, callType = "video", socketUser } = req;

      const initiatorName = `${socketUser?.first_name} ${socketUser?.last_name}`;

      if (socketUser?.uuid && userID !== socketUser.uuid) {
        throw new HttpException(
          403,
          "userID does not match authenticated user.",
        );
      }

      if (socketUser?.uuid) {
        await ChatRepository.assertChatUserAccess(chatId, socketUser.uuid);
      }

      const result = await ChatModel.findOneAndUpdate(
        { chatId, "users.uuid": userID },
        {
          $set: {
            "meetMetadata.onCall": false,
            "meetMetadata.startedAt": new Date(),
            "meetMetadata.startedBy": userID,
            "meetMetadata.callType": callType,
            "users.$[user].callStatus": "invited",
          },
        },
        {
          new: true,
          arrayFilters: [{ "user.isGuest": false }],
        },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (!result) return;

      const receiverId = result.users
        ?.filter(
          (u) =>
            u.uuid !== userID && u.inviteStatus !== "PENDING" && !u.isGuest,
        )
        ?.map((u) => u.uuid);

      // result.users.forEach(async (rcId) => {
      //   const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
      //   if (receiverSocketID) {
      //     receiverSocketID?.forEach((socket: any) => {
      //       if (socket?.socketId.length > 0) {
      //         NatsController.publishEvent("socket.emitSocketId", {
      //           socketId: socket?.socketId,
      //           emitter: "chat-update",
      //           payload: { ...result.toObject(), mode: "chat-updated" },
      //         });
      //       }
      //     });
      //   }
      // });

      const messagePayload = {
        chatId,
        message: [
          {
            type: "paragraph",
            children: [
              {
                text: `${initiatorName} has started a ${callType} call`,
              },
            ],
          },
        ],
        attachments: [],
        senderId: userID,
        messageType: "meet",
        callType,
        receiverId,
        messageId: uuidv4(),
      };

      this.chatSendMessage({ ...messagePayload, socketUser });

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMeetInitiate ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetTerminate(req: any) {
    try {
      const { chatId } = req;
      const result: any = await ChatModel.findOneAndUpdate(
        { chatId },
        {
          $set: {
            "users.$[].callStatus": "idle",
            "meetMetadata.onCall": false,
            "meetMetadata.startedAt": null,
            "meetMetadata.startedBy": null,
            "meetMetadata.callType": null,
          },
        },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      for (const rcId of result.users) {
        const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "chat-update",
                payload: { ...result.toObject(), mode: "chat-updated" },
              });

              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "meet-end",
                payload: { chatId },
              });
            }
          });
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMeetTerminate ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetInvite(req: any) {
    try {
      //       console.log("ChatRepository ~ chatMeetInvite");

      const {
        chatId,
        userID,
        callType = "video",
        receiverId,
        skipMeetingInvite = false,
      } = req;
      let userExist = true;

      const mainApiResponse = await MainApiService.callMainApi(
        "user/info-by-id",
        "POST",
        secret.PRIVATE_CALL_SECRET,
        { uuid: receiverId }, // Data if it's a POST request
      );
      const userSession = mainApiResponse?.data?.data?.result;

      if (userSession) {
        let result = await ChatModel.findOneAndUpdate(
          {
            chatId,
            "users.uuid": receiverId,
          },
          {
            $set: {
              "users.$[user].callStatus": skipMeetingInvite
                ? "idle"
                : "invited",
            },
          },
          {
            arrayFilters: [{ "user.uuid": receiverId }],
            new: true,
          },
        ).populate([
          {
            path: "lastMessage",
            select: "message attachments createdAt senderId",
          },
        ]);

        if (!result) {
          userExist = false;

          const userObj = {
            uuid: userSession.userUuid,
            email: userSession.email,
            name: `${userSession.first_name} ${userSession.last_name}`,
            extension: userSession.extension,
            unreadMsg: 0,
            callStatus: skipMeetingInvite ? "idle" : "invited",
            _id: userSession?._id,
          };

          const updated = await ChatModel.findOneAndUpdate(
            { chatId },
            { $push: { users: userObj } },
            { new: true },
          ).populate([
            {
              path: "lastMessage",
              select: "message attachments createdAt senderId",
            },
          ]);

          result = updated;
        }

        if (result) {
          for (const rcId of result.users) {
            const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
            if (receiverSocketID) {
              receiverSocketID?.forEach((socket: any) => {
                if (socket?.socketId.length > 0) {
                  if (!userExist && rcId.uuid === receiverId) {
                    NatsController.publishEvent("socket.emitSocketId", {
                      socketId: socket?.socketId,
                      emitter: "received-new-chat",
                      payload: result.toObject(),
                    });
                  }

                  NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socket?.socketId,
                    emitter: "chat-update",
                    payload: { ...result.toObject(), mode: "chat-updated" },
                  });
                }
              });
            }
          }

          if (!skipMeetingInvite) {
            const messagePayload = {
              chatId: chatId,
              message: [
                {
                  type: "paragraph",
                  children: [
                    {
                      text: `${userSession.first_name} ${userSession.last_name} invited to the call`,
                    },
                  ],
                },
              ],
              attachments: [],
              senderId: userID,
              messageType: "prompt",
              receiverId: [receiverId],
              messageId: uuidv4(),
            };

            this.chatSendMessage({
              ...messagePayload,
              messageType: "meet",
              callType,
            });

            const meetlogResult = await MeetLogModel.findOne({
              chatId,
              isActive: true,
            });
            if (meetlogResult) {
              const callResult = await MessageModel.findOne({
                chatId,
                meetLogId: meetlogResult._id,
                isParentThread: true,
              });

              if (callResult) {
                this.chatSendMessage({
                  ...messagePayload,
                  meetLogId: meetlogResult._id,
                  parentMsgId: callResult?.messageId,
                });
              }
            }
          }
        }

        // if (!skipMeetingInvite) {
        //   await MeetService.callMeetApi("meeting/join", "POST", {
        //     meetingId: chatId,
        //     companyId: userSession.company_uuid,
        //     userId: userSession.uuid,
        //     name: `${userSession.first_name} ${userSession.last_name}`,
        //     email: userSession.email,
        //   });
        // }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMeetInvite ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetJoin(req: any) {
    try {
      //       console.log("ChatRepository ~ chatMeetJoin");
      await sleep(5000);
      this.chatMeetInvite(req);
      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMeetJoin ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  // public static async chatMeetInviteAcceptLegacy(req:any) {
  //   try {
  //     const { chatId, userID, jid } = req;

  //     let result = await ChatModel.findOneAndUpdate(
  //       { chatId },
  //       {
  //         $set: { "users.$[u].callStatus": "joined" },
  //         $push: { "users.$[u].jid": jid },
  //       },
  //       {
  //         arrayFilters: [{ "u.uuid": userID }],
  //       },
  //     );

  //     await sleep(5000);

  //     /** */
  //     const meetlogResult = await MeetLogModel.findOne({
  //       chatId,
  //       isActive: true,
  //     });
  //     if (meetlogResult) {
  //       await MeetParticipantLogModel.findOneAndUpdate(
  //         { jid, endAt: null },
  //         { meetLogId: meetlogResult._id, chatId, userUuid: userID, jid },
  //         { upsert: true, new: true },
  //       );
  //     }
  //     /** */

  //     if (result) {
  //       if (!result.meetMetadata.onCall) {
  //         result = await ChatModel.findOneAndUpdate(
  //           { chatId },
  //           {
  //             $set: {
  //               meetMetadata: {
  //                 onCall: true,
  //                 startedAt: new Date(),
  //                 startedBy: userID,
  //                 callType: "video",
  //               },
  //             },
  //           },
  //         );
  //       }

  //       const joinedUser = result.users.find((u) => u.uuid === userID);
  //       const receiverId = result.users.map((u) => u.uuid);

  //       if (joinedUser && joinedUser?.isGuest) {
  //         const messagePayload = {
  //           chatId: chatId,
  //           message: [
  //             {
  //               type: "paragraph",
  //               children: [
  //                 {
  //                   text: `${joinedUser.name} joined the call`,
  //                 },
  //               ],
  //             },
  //           ],
  //           attachments: [],
  //           senderId: "",
  //           messageType: "prompt",
  //           receiverId: receiverId,
  //           messageId: uuidv4(),
  //         };

  //         const meetlogResult = await MeetLogModel.findOne({
  //           chatId,
  //           isActive: true,
  //         });
  //         if (meetlogResult) {
  //           const callResult = await MessageModel.findOne({
  //             chatId,
  //             meetLogId: meetlogResult._id,
  //             isParentThread: true,
  //           });

  //           if (callResult) {
  //             this.chatSendMessage({
  //               ...messagePayload,
  //               meetLogId: meetlogResult._id,
  //               parentMsgId: callResult?.messageId,
  //             });
  //           } else {
  //             const callMessagePayload = {
  //               chatId,
  //               message: [
  //                 {
  //                   type: "paragraph",
  //                   children: [
  //                     {
  //                       text: `Call Logs`,
  //                     },
  //                   ],
  //                 },
  //               ],
  //               attachments: [],
  //               senderId: "",
  //               messageType: "prompt",
  //               receiverId: receiverId,
  //               messageId: uuidv4(),
  //             };

  //             const callResult = await this.chatSendMessage({
  //               ...callMessagePayload,
  //               meetLogId: meetlogResult._id,
  //               isParentThread: true,
  //             });

  //             await this.chatSendMessage({
  //               ...messagePayload,
  //               meetLogId: meetlogResult._id,
  //               parentMsgId: callResult?.message?.messageId,
  //             });
  //           }
  //         }
  //       } else {
  //         const mainApiResponse = await MainApiService.callMainApi(
  //           "user/info-by-id",
  //           "POST",
  //           secret.PRIVATE_CALL_SECRET,
  //           { uuid: userID }, // Data if it's a POST request
  //         );
  //         const userSession = mainApiResponse?.data?.data?.result;

  //         if (userSession) {
  //           if (!joinedUser) {
  //             await ChatModel.findOneAndUpdate(
  //               { chatId },
  //               {
  //                 $push: {
  //                   users: {
  //                     uuid: userID,
  //                     email: userSession?.email,
  //                     name: `${userSession.first_name} ${userSession.last_name}`,
  //                     agencyName: "",
  //                     agencyId: "",
  //                     requestedBy: "",
  //                     extension: userSession.extension,
  //                     unreadMsg: 0,
  //                     callStatus: "joined",
  //                     jid: [jid],
  //                     isGuest: false,
  //                     isWaiting: false,
  //                   },
  //                 },
  //               },
  //             );

  //             receiverId.push(userID);
  //           }

  //           const messagePayload = {
  //             chatId: chatId,
  //             message: [
  //               {
  //                 type: "paragraph",
  //                 children: [
  //                   {
  //                     text: `${userSession.first_name} ${userSession.last_name} joined the call`,
  //                   },
  //                 ],
  //               },
  //             ],
  //             attachments: [],
  //             senderId: "",
  //             messageType: "prompt",
  //             receiverId: receiverId,
  //             messageId: uuidv4(),
  //           };

  //           const meetlogResult = await MeetLogModel.findOne({
  //             chatId,
  //             isActive: true,
  //           });
  //           if (meetlogResult) {
  //             const callResult = await MessageModel.findOne({
  //               chatId,
  //               meetLogId: meetlogResult._id,
  //               isParentThread: true,
  //             });
  //             if (callResult) {
  //               this.chatSendMessage({
  //                 ...messagePayload,
  //                 meetLogId: meetlogResult._id,
  //                 parentMsgId: callResult?.messageId,
  //               });
  //             } else {
  //               const callMessagePayload = {
  //                 chatId,
  //                 message: [
  //                   {
  //                     type: "paragraph",
  //                     children: [
  //                       {
  //                         text: `Call Logs`,
  //                       },
  //                     ],
  //                   },
  //                 ],
  //                 attachments: [],
  //                 senderId: "",
  //                 messageType: "prompt",
  //                 receiverId: receiverId,
  //                 messageId: uuidv4(),
  //               };
  //               const callResult = await this.chatSendMessage({
  //                 ...callMessagePayload,
  //                 meetLogId: meetlogResult._id,
  //                 isParentThread: true,
  //               });
  //               await this.chatSendMessage({
  //                 ...messagePayload,
  //                 meetLogId: meetlogResult._id,
  //                 parentMsgId: callResult?.message?.messageId,
  //               });
  //             }
  //           }
  //         }
  //       }

  //       result = await ChatModel.findOne({ chatId }).populate([
  //         { path: "lastMessage", select: "message attachments createdAt senderId" },
  //       ]);
  //       for (const rcId of result.users) {
  //         const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
  //         if (receiverSocketID) {
  //           receiverSocketID?.forEach((socket: any) => {
  //             if (socket?.socketId.length > 0) {
  //               NatsController.publishEvent("socket.emitSocketId", {
  //                 socketId: socket?.socketId,
  //                 emitter: "chat-update",
  //                 payload: { ...result.toObject(), mode: "chat-updated" },
  //               });
  //             }
  //           });
  //         }
  //       }
  //     }

  //     return;
  //   } catch (err) {
  //     console.error("ChatRepository ~ chatMeetInviteAccept ~ err:", err);
  //     ChatRepository.throwRepositoryError(err);
  //   }
  // }

  public static async chatMeetInviteAccept(req: any) {
    try {
      const { chatId, userID, jid, socketUser } = req;

      // const result = await ChatModel.findOneAndUpdate(
      //   { chatId },
      //   {
      //     $set: { "users.$[u].callStatus": "joined" },
      //     $addToSet: { "users.$[u].jid": jid },
      //   },
      //   {
      //     new: true,
      //     arrayFilters: [{ "u.uuid": userID }],
      //   },
      // ).populate([
      //   {
      //     path: "lastMessage",
      //     select: "message attachments createdAt senderId",
      //   },
      // ]);

      let result = await ChatModel.findOneAndUpdate(
        { chatId, "users.uuid": userID },
        {
          $set: { "users.$.callStatus": "joined" },
          $addToSet: { "users.$.jid": jid },
        },
        { new: true },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      // 2. If user not found → push new user
      if (!result) {
        const chat = await ChatModel.findOne(
          { chatId },
          { companyUuid: 1 },
        ).lean();

        const socketUserCompanyUuid =
          socketUser?.company_uuid || socketUser?.companyUuid;

        const isSameCompany =
          Boolean(chat?.companyUuid) &&
          Boolean(socketUserCompanyUuid) &&
          chat?.companyUuid === socketUserCompanyUuid;
        const isGuest = !isSameCompany;

        const userObj = {
          uuid: socketUser?.userId || socketUser?.uuid,
          email: socketUser.email,
          name: `${socketUser.first_name} ${socketUser.last_name}`,
          extension: socketUser.extension || "",
          unreadMsg: 0,
          callStatus: "joined",
          jid: [jid],
          isGuest,
        };

        result = await ChatModel.findOneAndUpdate(
          { chatId },
          {
            $push: {
              users: userObj,
            },
          },
          { new: true },
        ).populate([
          {
            path: "lastMessage",
            select: "message attachments createdAt senderId",
          },
        ]);
      }

      if (result && !result?.meetMetadata?.startedBy) {
        const updatedMeetMeta = await ChatModel.findOneAndUpdate(
          { chatId, "meetMetadata.startedBy": { $type: 10 } },
          {
            $set: {
              "meetMetadata.startedBy": userID,
              "meetMetadata.callType": "video",
            },
          },
          { new: true },
        ).populate([
          {
            path: "lastMessage",
            select: "message attachments createdAt senderId",
          },
        ]);

        if (updatedMeetMeta) {
          result = updatedMeetMeta;
        }
      }

      if (result) {
        if (socketUser?.type === "guest") {
          NatsController.publishEvent("socket.emitSocketId", {
            socketId: userID,
            emitter: "received-new-chat",
            payload: result.toObject(),
          });
        }

        result.users.forEach(async (rcId) => {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        });
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMeetInviteAccept ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetInviteDecline(req: any) {
    try {
      const { chatId, userID } = req;
      //       console.log(
      //         "ChatRepository ~ chatMeetInviteDecline ~ chatId, userID:",
      //         chatId,
      //         userID,
      //       );

      const chatDoc = await ChatModel.findOne({ chatId });
      if (chatDoc) {
        const initiatorUser = chatDoc?.users.find((v) => v.uuid === userID);

        if (
          !chatDoc.isGroupChat ||
          (initiatorUser && initiatorUser?.callStatus !== "joined")
        ) {
          const update = chatDoc.isGroupChat
            ? { "users.$.callStatus": "idle" }
            : {
                "users.$[].callStatus": "idle",
                "meetMetadata.onCall": false,
                "meetMetadata.startedAt": null,
                "meetMetadata.startedBy": null,
                "meetMetadata.callType": null,
              };

          const result = await ChatModel.findOneAndUpdate(
            {
              chatId,
              ...(chatDoc.isGroupChat ? { "users.uuid": userID } : {}),
            },
            {
              $set: update,
            },
            { new: true },
          ).populate([
            {
              path: "lastMessage",
              select: "message attachments createdAt senderId",
            },
          ]);

          if (result) {
            for (const rcId of result.users) {
              const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
              if (receiverSocketID) {
                receiverSocketID?.forEach((socket: any) => {
                  if (socket?.socketId.length > 0) {
                    NatsController.publishEvent("socket.emitSocketId", {
                      socketId: socket?.socketId,
                      emitter: "chat-update",
                      payload: { ...result.toObject(), mode: "chat-updated" },
                    });
                    if (!result.isGroupChat) {
                      NatsController.publishEvent("socket.emitSocketId", {
                        socketId: socket?.socketId,
                        emitter: "meet-end",
                        payload: { chatId },
                      });
                    }
                  }
                });
              }
            }

            if (initiatorUser?.callStatus !== "joined") {
              const receiverId = result.users.map((u) => u.uuid);
              const messagePayload = {
                chatId: chatId,
                message: [
                  {
                    type: "paragraph",
                    children: [
                      {
                        text: `${initiatorUser?.name} declined the call`,
                      },
                    ],
                  },
                ],
                attachments: [],
                senderId: "",
                messageType: "prompt",
                receiverId: receiverId,
                messageId: uuidv4(),
              };

              const meetlogResult = await MeetLogModel.findOne({
                chatId,
                isActive: true,
              });
              if (meetlogResult) {
                const callResult = await MessageModel.findOne({
                  chatId,
                  meetLogId: meetlogResult._id,
                  isParentThread: true,
                });
                if (callResult) {
                  this.chatSendMessage({
                    ...messagePayload,
                    meetLogId: meetlogResult._id,
                    parentMsgId: callResult?.messageId,
                  });
                }
              }
            }
          }
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMeetInviteDecline ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetEnd(req: any) {
    try {
      const { chatId, userID } = req;

      const result: any = await ChatModel.findOne({ chatId });
      if (result) {
        if (result.admins.includes(userID)) {
          if (!result?.onCall && result?.groupType === "MEETING") {
            await MeetService.callMeetApi(
              "meeting/ongoing-meeting-update",
              "POST",
              {
                meetingId: chatId,
                action: "end",
              },
            );
          }

          for (const rcId of result.users) {
            const receiverSocketID = await CommonHelper.getSession(rcId.uuid);

            if (receiverSocketID) {
              receiverSocketID?.forEach((socket: any) => {
                if (socket?.socketId.length > 0) {
                  NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socket?.socketId,
                    emitter: "meet-end",
                    payload: { chatId },
                  });
                }
              });
            }
          }

          return true;
        } else {
          throw Error(`You have no access to end this meeting!`);
        }
      } else {
        throw Error(`Meeting does not exist!`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatMeetEnd ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetLeave(req: any) {
    try {
      const { chatId, userID } = req;

      const result = await ChatModel.findOne({ chatId });
      if (result) {
        const receiverSocketID = await CommonHelper.getSession(userID);

        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "meet-end",
                payload: { chatId },
              });
            }
          });
        }

        return true;
      } else {
        throw Error(`Meeting does not exist!`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatMeetLeave ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMeetInviteMissed(req: any) {
    try {
      const { chatId, userID } = req;

      const chatDoc = await ChatModel.findOne({ chatId });
      if (chatDoc) {
        const initiatorUser = chatDoc?.users.find((v) => v.uuid === userID);
        if (initiatorUser?.callStatus !== "joined") {
          const update = chatDoc.isGroupChat
            ? { "users.$.callStatus": "idle" }
            : {
                "users.$[].callStatus": "idle",
                "meetMetadata.onCall": false,
                "meetMetadata.startedAt": null,
                "meetMetadata.startedBy": null,
                "meetMetadata.callType": null,
              };

          const result = await ChatModel.findOneAndUpdate(
            {
              chatId,
              ...(chatDoc.isGroupChat ? { "users.uuid": userID } : {}),
            },
            {
              $set: update,
            },
            { new: true },
          ).populate([
            {
              path: "lastMessage",
              select: "message attachments createdAt senderId",
            },
          ]);

          if (result) {
            for (const rcId of result.users) {
              const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
              if (receiverSocketID) {
                receiverSocketID?.forEach((socket: any) => {
                  if (socket?.socketId.length > 0) {
                    NatsController.publishEvent("socket.emitSocketId", {
                      socketId: socket?.socketId,
                      emitter: "chat-update",
                      payload: { ...result.toObject(), mode: "chat-updated" },
                    });

                    if (!result.isGroupChat) {
                      NatsController.publishEvent("socket.emitSocketId", {
                        socketId: socket?.socketId,
                        emitter: "meet-end",
                        payload: { chatId },
                      });
                    }
                  }
                });
              }
            }

            const receiverId = result.users.map((u) => u.uuid);

            const messagePayload = {
              chatId: chatId,
              message: [
                {
                  type: "paragraph",
                  children: [
                    {
                      text: `${initiatorUser?.name} missed the call`,
                    },
                  ],
                },
              ],
              attachments: [],
              senderId: "",
              messageType: "prompt",
              receiverId: receiverId,
              messageId: uuidv4(),
            };

            // this.chatSendMessage(messagePayload);

            const meetlogResult = await MeetLogModel.findOne({
              chatId,
              isActive: true,
            });
            if (meetlogResult) {
              const callResult = await MessageModel.findOne({
                chatId,
                meetLogId: meetlogResult._id,
                isParentThread: true,
              });

              if (callResult) {
                this.chatSendMessage({
                  ...messagePayload,
                  meetLogId: meetlogResult._id,
                  parentMsgId: callResult?.messageId,
                });
              }
            }
          }
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatMeetInviteMissed ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUpdateName(req: any): Promise<any> {
    try {
      const { chatId, name } = req;

      const result = await ChatModel.findOneAndUpdate(
        { chatId },
        { name },
        { new: true },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (result) {
        if (result.isGroupChat && result.groupType === "MEETING") {
          await MeetService.callMeetApi(
            "meeting/update/name",
            "POST",
            { meetingId: chatId, name }, // Data if it's a POST request
          );
        }

        for (const rcId of result.users) {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatUpdateName ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatActivityCreate(req: any): Promise<any> {
    try {
      const { fromUUID, toUUID, activity, chatId, companyId, type } = req;

      const result = await ChatActivities.create({
        fromUUID: fromUUID,
        toUUID: toUUID,
        activity: activity,
        chatId: chatId,
        companyId: companyId || null,
        type: type,
      });

      CommonHelper.notifyViaEvent("activity-append", result, toUUID);
      CommonHelper.notifyActivityCount(toUUID);

      return;
    } catch (err) {
      console.error("ChatRepository ~ chatActivityCreate ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatActivityStatus(req: any): Promise<any> {
    try {
      const { userID, type, activityID } = req;

      const filter: any = { toUUID: userID, unread: true };

      if (type && type !== "all") {
        filter.type = type.toUpperCase();
      } else if (activityID) {
        filter._id = activityID;
      }

      await ChatActivities.updateMany(filter, { $set: { unread: false } });

      CommonHelper.notifyActivityCount(req.userID);
      return;
    } catch (err) {
      console.error("ChatRepository ~ chatActivityStatus ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatToggleSubAdmin(req: any): Promise<any> {
    try {
      const { chatId, subAdminID } = req;

      const result = await ChatModel.findOneAndUpdate(
        { chatId },
        [
          {
            $set: {
              subAdmins: {
                $cond: [
                  { $in: [subAdminID, "$subAdmins"] },
                  {
                    $filter: {
                      input: "$subAdmins",
                      cond: { $ne: ["$$this", subAdminID] },
                    },
                  },
                  { $concatArrays: ["$subAdmins", [subAdminID]] },
                ],
              },
            },
          },
        ],
        { new: true },
      ).populate({
        path: "lastMessage",
        select: "message attachments createdAt senderId",
      });

      if (result) {
        result.users.forEach(async (rcId) => {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        });

        return result;
      } else {
        throw new HttpException(422, `Incorrect chatId`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatToggleSubAdmin ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUpdateGroupImage(req: any): Promise<any> {
    try {
      const { chatId, avatar } = req;

      const result = await ChatModel.findOneAndUpdate(
        { chatId },
        { $set: { avatar } },
        { new: true },
      ).populate({
        path: "lastMessage",
        select: "message attachments createdAt senderId",
      });

      if (result) {
        result.users.forEach(async (rcId) => {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        });

        return;
      } else {
        throw new HttpException(422, `Incorrect chatId`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatUpdateGroupImage ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatRemoveGroupImage(req: any): Promise<any> {
    try {
      const { chatId } = req;

      const result = await ChatModel.findOneAndUpdate(
        { chatId },
        { $set: { avatar: null } },
        { new: true },
      ).populate({
        path: "lastMessage",
        select: "message attachments createdAt senderId",
      });

      if (result) {
        result.users.forEach(async (rcId) => {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        });

        return;
      } else {
        throw new HttpException(422, `Incorrect chatId`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatRemoveGroupImage ~ err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatRecentMeeting(request: any): Promise<any> {
    try {
      const { userID: userId, socketId } = request;

      const response = await EventTask.find({
        category: "EVENT",
        isDeleted: false,
        startTimeUtc: { $gt: Date.now() },
        $or: [{ createdById: userId }, { "assignTo.userId": userId }],
      })
        .sort({ startTime: 1 }) // ascending
        .limit(3)
        .exec();

      const formatted = response.map((item) => ({
        ...item.toObject(),
        startTime: moment(item.startTime).format("YYYY-MM-DD HH:mm:ss"),
        endTime: moment(item.endTime).format("YYYY-MM-DD HH:mm:ss"),
      }));

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter: "recent-meeting",
        payload: formatted,
      });

      return response;
    } catch (err) {
      console.error("ChatRepository ~ chatRecentMeeting - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatRecentTask(request: any): Promise<any> {
    try {
      const { userID: userId, socketId } = request;

      const response = await EventTask.find({
        category: "TASK",
        isDeleted: false,
        endTimeUtc: { $gt: Date.now() },
        $or: [{ createdById: userId }, { "assignTo.userId": userId }],
      })
        .sort({ startTime: 1 }) // ascending
        .limit(3)
        .exec();

      const formatted = response.map((item) => ({
        ...item.toObject(),
        startTime: moment(item.startTime).format("YYYY-MM-DD HH:mm:ss"),
        endTime: moment(item.endTime).format("YYYY-MM-DD HH:mm:ss"),
      }));

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter: "recent-task",
        payload: formatted,
      });

      return response;
    } catch (err) {
      console.error("ChatRepository ~ chatRecentTask - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatCreateEventChannel(request: any): Promise<any> {
    try {
      const { meetingId, name, type, members = [], userData } = request;
      //       console.log(
      //         "ChatRepository ~ chatCreateEventChannel ~ request:",
      //         request,
      //       );

      if (meetingId) {
        const user_uuid = members.map((m: any) => m.uuid);

        const users = members.map((m: any) => ({
          uuid: m.uuid,
          email: m.email,
          name: m.name,
          agencyName: "",
          agencyId: "",
          requestedBy: "",
          extension: m.extension,
          unreadMsg: 0,
          callStatus: "idle",
          isGuest: m.type === "GUEST",
          isWaiting: false,
        }));

        const existingChat = await ChatModel.findOne({ chatId: meetingId });
        if (existingChat) {
          //           console.log(
          //             "ChatRepository ~ chatCreateEventChannel ~ existingChat: IF",
          //           );
          const result = await ChatModel.findOneAndUpdate(
            { chatId: meetingId },
            {
              $set: {
                admins: [userData?.uuid],
                companyUuid: userData?.companyUuid,
                users: users,
                name,
                updatedAt: new Date(),
              },
            },
          ).populate([
            {
              path: "lastMessage",
              select: "message attachments createdAt senderId",
            },
          ]);

          if (result) {
            for (const rcId of result.users) {
              const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
              if (receiverSocketID) {
                receiverSocketID?.forEach((socket: any) => {
                  if (socket?.socketId.length > 0) {
                    NatsController.publishEvent("socket.emitSocketId", {
                      socketId: socket?.socketId,
                      emitter: "chat-update",
                      payload: { ...result.toObject(), mode: "chat-updated" },
                    });
                  }
                });
              }
            }
          }
        } else {
          //           console.log(
          //             "ChatRepository ~ chatCreateEventChannel ~ existingChat: ELSE",
          //           );
          await ChatRepository.chatCreate({
            chatId: meetingId,
            admins: [userData?.uuid],
            company_uuid: userData?.companyUuid,
            isGroupChat: true,
            groupType: "MEETING",
            contextId: meetingId,
            name: name,
            users: users,
            meetMetadata: {
              onCall: false,
              startedAt: type === "INSTANT" ? new Date() : null,
              startedBy: type === "INSTANT" ? userData?.uuid : null,
              callType: type === "INSTANT" ? "video" : null,
            },
          });

          const messagePayload = {
            chatId: meetingId,
            message: [
              {
                type: "paragraph",
                children: [
                  {
                    text: `${userData?.name} has created a channel`,
                  },
                ],
              },
            ],
            attachments: [],
            senderId: userData?.uuid,
            messageType: "prompt",
            receiverId: user_uuid.filter(
              (uuid: any) => uuid !== userData?.uuid,
            ),
            messageId: uuidv4(),
          };

          await ChatRepository.chatSendMessage(messagePayload);
        }
      } else {
        console.warn(
          "[ChatRepository.chatCreateEventChannel] skipped because meetingId is missing",
          { requestedBy: userData?.uuid },
        );
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatCreateEventChannel - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUpdateUserData(request: any): Promise<any> {
    try {
      let { domain, userID, name, email, extension } = request;
      //       console.log(
      //         "ChatRepository ~ chatUpdateUserData ~ domain, userID, name, email, extension:",
      //         domain,
      //         userID,
      //         name,
      //         email,
      //         extension,
      //       );

      const chatCount = await ChatModel.countDocuments({
        "users.uuid": userID,
      });

      if (chatCount > 0) {
        // const result = await UserSessionModel.findOneAndUpdate(
        //   { userUuid: userID },
        //   {
        //     $set: {
        //       fullName: name,
        //       email: email,
        //     },
        //   },
        // );

        const result1 = await ChatModel.updateMany(
          { "users.uuid": userID },
          {
            $set: {
              "users.$[user].name": name,
              "users.$[user].email": email,
              "users.$[user].extension": extension,
            },
          },
          {
            arrayFilters: [{ "user.uuid": userID }],
          },
        );

        const result2 = await MessageModel.updateMany(
          {
            receiverId: userID,
            "message.children": {
              $elemMatch: {
                type: "mention",
                userId: userID,
              },
            },
          },
          {
            $set: {
              "message.$[msg].children.$[child].character": name,
            },
          },
          {
            arrayFilters: [
              {
                "msg.children": {
                  $elemMatch: {
                    type: "mention",
                    userId: userID,
                  },
                },
              },
              {
                "child.type": "mention",
                "child.userId": userID,
              },
            ],
          },
        );

        NatsController.publishEvent("socket.emitSocketId", {
          socketId: domain,
          emitter: "user-detail-update",
          payload: { userID, name, email, extension },
        });

        // NatsController.publishEvent("socket.emitSocketId", {
        //   socketId: domain,
        //   emitter: "schedule-meeting-update",
        //   payload: {},
        // });

        // NatsController.publishEvent("socket.emitSocketId", {
        //   socketId: domain,
        //   emitter: "calendar-update",
        //   payload: {},
        // });
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatUpdateUserData - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatManageMute(request: any): Promise<any> {
    try {
      const { chatId, userID, mute } = request;

      const result = await ChatModel.findOneAndUpdate(
        { chatId },
        mute
          ? { $addToSet: { isMuted: userID } }
          : { $pull: { isMuted: userID } },
        { new: true },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (result) {
        result.users.forEach(async (rcId) => {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });
              }
            });
          }
        });

        return;
      } else {
        throw new HttpException(422, `Incorrect chatId`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatManageMute - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatExitGroup(request: any): Promise<any> {
    try {
      const { chatId, userID } = request;

      const queryResult = await ChatModel.findOneAndUpdate(
        { chatId },
        {
          $pull: {
            subAdmins: userID,
            isHidden: userID,
            isMuted: userID,
            favoriteChats: userID,
            users: { uuid: userID },
            "permissions.send_message.value": userID,
            "permissions.file_sharing.value": userID,
            "permissions.download_files.value": userID,
            "permissions.make_audio_video_calls.value": userID,
            "permissions.screen_share.value": userID,
            "permissions.edit_message.value": userID,
            "permissions.delete_message.value": userID,
            "permissions.add_remove_participants.value": userID,
            "permissions.edit_channel_name.value": userID,
          },
          $unset: {
            [`metaData.unReads.${userID}`]: "",
          },
        },
        {
          new: false,
          projection: { users: 1 },
        },
      );

      if (queryResult) {
        const exitedUser = queryResult.users.find((u) => u.uuid === userID);
        const receiverId = queryResult.users
          .filter((uuid) => uuid !== userID)
          ?.map((u) => u.uuid);

        const messagePayload = {
          chatId,
          message: [
            {
              type: "paragraph",
              children: [
                {
                  text: `${exitedUser?.name} has left the channel`,
                },
              ],
            },
          ],
          attachments: [],
          senderId: userID,
          messageType: "prompt",
          receiverId: receiverId,
          messageId: uuidv4(),
        };

        ChatRepository.chatSendMessage({ ...messagePayload });

        const senderSocketID = await CommonHelper.getSession(userID);
        if (senderSocketID) {
          senderSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "chat-exit",
                payload: { chatId },
              });
            }
          });
        }

        const result = await ChatModel.findOne({ chatId }).populate([
          {
            path: "lastMessage",
            select: "message attachments createdAt senderId",
          },
        ]);
        if (result) {
          for (const rcId of result.users) {
            const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
            if (receiverSocketID) {
              receiverSocketID?.forEach((socket: any) => {
                if (socket?.socketId.length > 0) {
                  NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socket?.socketId,
                    emitter: "chat-update",
                    payload: { ...result.toObject(), mode: "chat-updated" },
                  });
                }
              });
            }
          }
        }

        return;
      } else {
        throw new HttpException(422, `Incorrect chatId`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatManageMute - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatMessageSeenList(request: any): Promise<any> {
    try {
      const { chatId, messageId } = request;

      const result = await MessageModel.findOne(
        { chatId, messageId, isDeleted: false },
        { seenBy: 1, _id: 0 }, // only return seenBy
      ).lean();

      return result?.seenBy || [];
    } catch (err) {
      console.error("ChatRepository ~ chatMessageSeenList - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatLeaveBeforeJoin(request: any): Promise<any> {
    try {
      const { chatId, userID } = request;

      const result: any = await ChatModel.findOneAndUpdate(
        { chatId },
        {
          $set: { "users.$[u].callStatus": "idle" },
        },
        {
          arrayFilters: [{ "u.uuid": userID }],
          new: true,
        },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      for (const rcId of result.users) {
        const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
        if (receiverSocketID) {
          receiverSocketID?.forEach((socket: any) => {
            if (socket?.socketId.length > 0) {
              NatsController.publishEvent("socket.emitSocketId", {
                socketId: socket?.socketId,
                emitter: "chat-update",
                payload: { ...result.toObject(), mode: "chat-updated" },
              });
            }
          });
        }
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatMessageSeenList - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUserKicked(request: any): Promise<any> {
    try {
      const { chatId, userID } = request;

      const receiverSocketID = await CommonHelper.getSession(userID);
      if (receiverSocketID) {
        receiverSocketID?.forEach((socket: any) => {
          if (socket?.socketId.length > 0) {
            NatsController.publishEvent("socket.emitSocketId", {
              socketId: socket?.socketId,
              emitter: "user-kicked",
              payload: { chatId, userID },
            });
          }
        });
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatUserKicked - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatUserLeft(request: any): Promise<any> {
    try {
      const { userID } = request;

      const result = await ChatModel.find({
        users: {
          $elemMatch: {
            uuid: userID,
            callStatus: "ringing",
          },
        },
      });

      result.forEach((chat) => {
        this.chatLeaveBeforeJoin({ chatId: chat.chatId, userID });
      });

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatUserLeft - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatGlobalSearch(request: any): Promise<any> {
    try {
      const { userID, category, keyword, page = 1, limit = 30 } = request;

      // const { companyUuid } = await UserSessionModel.findOne({
      //   userUuid: userID,
      // })
      //   .select("companyUuid")
      //   .lean();

      let messageResult: any[] = [];
      let meetingResult: any[] = [];
      let channelResult: any[] = [];
      let peopleResult: any[] = [];

      const messageFilter = {
        isDeleted: false,
        messageType: "message",
        isHidden: { $ne: userID },
        $or: [{ senderId: userID }, { receiverId: userID }],
        message: {
          $elemMatch: {
            children: {
              $elemMatch: {
                text: { $regex: keyword, $options: "i" },
              },
            },
          },
        },
      };

      const chatFilter = {
        isGroupChat: true,
        isDeleted: false,
        "users.uuid": userID,
        $or: [
          { name: { $regex: keyword, $options: "i" } },
          { "users.name": { $regex: keyword, $options: "i" } },
          { "users.email": { $regex: keyword, $options: "i" } },
        ],
      };

      // const peopleFilter = {
      //   companyUuid: companyUuid,
      //   userUuid: { $ne: userID },
      //   $or: [
      //     { name: { $regex: keyword, $options: "i" } },
      //     { email: { $regex: keyword, $options: "i" } },
      //   ],
      // };

      // if (category === "all") {
      //   messageResult = await MessageModel.find(messageFilter)
      //     .sort({ createdAt: -1 })
      //     .limit(5)
      //     .lean();

      //   const chatAggregateResult = await ChatModel.aggregate([
      //     {
      //       $match: {
      //         ...chatFilter,
      //         groupType: { $in: ["MEETING", "CHANNEL"] },
      //       },
      //     },
      //     {
      //       $facet: {
      //         meetings: [
      //           { $match: { groupType: "MEETING" } },
      //           { $sort: { createdAt: -1 } },
      //           { $limit: 5 },
      //         ],
      //         channels: [
      //           { $match: { groupType: "CHANNEL" } },
      //           { $sort: { createdAt: -1 } },
      //           { $limit: 5 },
      //         ],
      //       },
      //     },
      //   ]);

      //   if (chatAggregateResult.length) {
      //     meetingResult = chatAggregateResult[0].meetings || [];
      //     channelResult = chatAggregateResult[0].channels || [];
      //   }

      //   peopleResult = await UserSessionModel.find(peopleFilter)
      //     .sort({ createdAt: -1 })
      //     .limit(5)
      //     .lean();
      // } else {
      //   if (category === "message") {
      //     messageResult = await MessageModel.find({ ...messageFilter })
      //       .skip((page - 1) * limit || 0)
      //       .sort({ createdAt: -1 })
      //       .limit(limit)
      //       .lean();
      //   } else if (category === "meeting") {
      //     meetingResult = await ChatModel.find({
      //       ...chatFilter,
      //       groupType: "MEETING",
      //     })
      //       .skip((page - 1) * limit || 0)
      //       .sort({ createdAt: -1 })
      //       .limit(limit)
      //       .lean();
      //   } else if (category === "channel") {
      //     channelResult = await ChatModel.find({
      //       ...chatFilter,
      //       groupType: "CHANNEL",
      //     })
      //       .skip((page - 1) * limit || 0)
      //       .sort({ createdAt: -1 })
      //       .limit(limit)
      //       .lean();
      //   } else if (category === "people") {
      //     peopleResult = await UserSessionModel.find(peopleFilter)
      //       .skip((page - 1) * limit || 0)
      //       .sort({ createdAt: -1 })
      //       .limit(limit)
      //       .lean();
      //   }
      // }

      return {
        message: messageResult,
        meeting: meetingResult,
        channel: channelResult,
        people: peopleResult,
      };
    } catch (err) {
      console.error("ChatRepository ~ chatGlobalSearch - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatJoinWaitingRoom(request: any): Promise<any> {
    try {
      const { chatId, userID, socketUser } = request;

      const result = await ChatModel.findOne({ chatId });
      if (result) {
        if (result?.meetMetadata?.onCall) {
          // const newUser: any = {
          //     uuid: userID,
          //     name: socketUser?.name,
          //     email: socketUser?.email,
          //     isGuest: true,
          //     isWaiting: true
          // };

          // result.users.push(newUser);
          // await result.save();

          let updatedUser = null;

          const existingUser: any = result.users.find(
            (user) => user.uuid === userID,
          );

          if (existingUser) {
            existingUser.name = socketUser?.name;
            existingUser.isWaiting = true;
            updatedUser = existingUser;
          } else {
            const newUser: any = {
              uuid: userID,
              crm_uuid: "",
              name: socketUser?.name,
              email: socketUser?.email,
              agencyName: "",
              agencyId: "",
              requestedBy: "",
              extension: "",
              isGuest: true,
              isWaiting: true,
            };

            result.users.push(newUser);
            updatedUser = newUser;
          }

          await result.save();

          const updatedResult = await result.populate([
            {
              path: "lastMessage",
              select: "message attachments createdAt senderId",
            },
          ]);

          for (const rcId of result.users) {
            if (!rcId.isGuest) {
              const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
              if (receiverSocketID) {
                receiverSocketID?.forEach((socket: any) => {
                  if (socket?.socketId.length > 0) {
                    NatsController.publishEvent("socket.emitSocketId", {
                      socketId: socket?.socketId,
                      emitter: "chat-update",
                      payload: {
                        ...updatedResult.toObject(),
                        mode: "chat-updated",
                      },
                    });

                    // NatsController.publishEvent("socket.emitSocketId", {
                    //     socketId: socket?.socketId,
                    //     emitter: "guest-added",
                    //     payload: { ...updatedUser }
                    // });
                  }
                });
              }
            }
          }

          return true;
        } else {
          throw new HttpException(
            422,
            `Meeting has not started yet. Please wait for the host to start the meeting.`,
          );
        }
      } else {
        throw new HttpException(422, `Incorrect chatId`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatJoinWaitingRoom - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatApproveWaitingRoom(request: any): Promise<any> {
    try {
      const { chatId, userID } = request;

      let result = await ChatModel.findOneAndUpdate(
        { chatId },
        {
          $set: { "users.$[user].isWaiting": false },
        },
        {
          arrayFilters: [{ "user.uuid": userID }],
          new: true,
        },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (result) {
        NatsController.publishEvent("socket.emitSocketId", {
          socketId: userID,
          emitter: "guest-approved",
          payload: {},
        });

        NatsController.publishEvent("socket.emitSocketId", {
          socketId: userID,
          emitter: "received-new-chat",
          payload: result.toObject(),
        });

        for (const rcId of result.users) {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });

                // NatsController.publishEvent("socket.emitSocketId", {
                //     socketId: socket?.socketId,
                //     emitter: "guest-approved",
                //     payload: { chatId, userID }
                // });
              }
            });
          }
        }

        return true;
      } else {
        throw new HttpException(422, `Incorrect chatId.`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatApproveWaitingRoom - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatDeclineWaitingRoom(request: any): Promise<any> {
    try {
      const { chatId, userID } = request;

      let result = await ChatModel.findOneAndUpdate(
        { chatId },
        {
          $set: { "users.$[user].isWaiting": false },
        },
        {
          arrayFilters: [{ "user.uuid": userID }],
          new: true,
        },
      ).populate([
        {
          path: "lastMessage",
          select: "message attachments createdAt senderId",
        },
      ]);

      if (result) {
        NatsController.publishEvent("socket.emitSocketId", {
          socketId: userID,
          emitter: "guest-declined",
          payload: {},
        });

        for (const rcId of result.users) {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "chat-update",
                  payload: { ...result.toObject(), mode: "chat-updated" },
                });

                // NatsController.publishEvent("socket.emitSocketId", {
                //     socketId: socket?.socketId,
                //     emitter: "guest-declined",
                //     payload: { chatId, userID }
                // });
              }
            });
          }
        }

        return true;
      } else {
        throw new HttpException(422, `Incorrect chatId.`);
      }
    } catch (err) {
      console.error("ChatRepository ~ chatDeclineWaitingRoom - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async prosodyEvents(request: any): Promise<any> {
    try {
      // if (request?.body) {
      //   const body = request?.body[0];
      //   const event_type = body["event_type"];

      //   if (
      //     [
      //       "room_created",
      //       "occupant_joined",
      //       "occupant_leaving",
      //       "room_destroyed",
      //     ].includes(event_type)
      //   ) {
      //     const room = body["room"].slice(
      //       body["room"].indexOf("(") + 1,
      //       body["room"].indexOf("@"),
      //     );
      //     console.log("ChatRepository ~ prosodyEvents ~ room:", room);

      //     if (room.startsWith("dev_")) {
      //       const url =
      //         "";

      //       const response = await fetch(url, {
      //         method: "POST",
      //         headers: {
      //           "Content-Type": "application/json",
      //         },
      //         body: JSON.stringify(request),
      //       });

      //       const data = await response.json();
      //       console.log("ChatRepository ~ prosodyEvents ~ data:", data);
      //     } else if (room.startsWith("qa_")) {
      //       const url =
      //         "";

      //       const response = await fetch(url, {
      //         method: "POST",
      //         headers: {
      //           "Content-Type": "application/json",
      //         },
      //         body: JSON.stringify(request),
      //       });

      //       const data = await response.json();
      //       console.log("ChatRepository ~ prosodyEvents ~ data:", data);
      //     } else if (room.startsWith("live_")) {
      //       this.processProsodyEvents(request);
      //     }
      //   }
      // }

      return;
    } catch (err) {
      console.error("ChatRepository ~ prosodyEvents - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async processProsodyEvents(request: any): Promise<any> {
    try {
      //       console.log(
      //         "🚀 ~ ChatRepository ~ processProsodyEvents ~ request?.body:",
      //         JSON.stringify(request?.body),
      //       );
      if (request?.body) {
        const body = request?.body[0];
        const event_type = body["event_type"];

        if (
          [
            "room_created",
            "occupant_joined",
            "occupant_leaving",
            "room_destroyed",
          ].includes(event_type)
        ) {
          let room = body["room"].slice(
            body["room"].indexOf("(") + 1,
            body["room"].indexOf("@"),
          );

          room = room.replace(/^(dev_|qa_|live_)/, "");
          const jid = body?.["jid"]?.split("/")?.[1] || "";

          //           console.log(
          //             "ChatRepository ~ processProsodyEvents ~ room-2:",
          //             event_type,
          //             room,
          //             jid,
          //           );

          await ProsodyLogModel.create({
            event_type,
            room,
            jid,
            body,
          });

          //           console.log(
          //             "🚀 ~ ChatRepository ~ processProsodyEvents ~ room:",
          //             room,
          //           );
          if (event_type === "room_created") {
            const meetlogResult = await MeetLogModel.create({
              chatId: room,
              startAt: new Date(),
              endAt: null,
            });

            const chatResult = await ChatModel.findOneAndUpdate(
              { chatId: room },
              {
                "meetMetadata.onCall": true,
                "meetMetadata.startedAt": new Date(),
              },
              { new: true },
            ).populate([
              {
                path: "lastMessage",
                select: "message attachments createdAt senderId",
              },
            ]);

            if (chatResult) {
              /**if required then call video-meet api here*/
              if (chatResult?.groupType === "MEETING") {
                const messageResult = await MessageModel.findOne({
                  messageType: "event",
                  "event.meetingId": room,
                }).lean();

                if (messageResult) {
                  await ChatRepository.chatUpdateMessage({
                    ...messageResult,
                    socketUser: { uuid: messageResult?.senderId },
                    event: {
                      ...messageResult.event,
                      status: eventStatus.START,
                    },
                  });
                }

                await MeetService.callMeetApi(
                  "meeting/ongoing-meeting-update",
                  "POST",
                  {
                    meetingId: room,
                    action: "start",
                  },
                );
              }
              /**if required then call video-meet api here*/

              const receiverId = chatResult.users.map((u) => u.uuid);
              const callType = chatResult.meetMetadata.callType;
              const startedBy = chatResult.meetMetadata.startedBy;
              const startedUser = chatResult.users.find(
                (u) => u.uuid === startedBy,
              );

              const callMessagePayload = {
                chatId: room,
                message: [
                  {
                    type: "paragraph",
                    children: [
                      {
                        text: `Call Logs`,
                      },
                    ],
                  },
                ],
                attachments: [],
                senderId: "",
                messageType: "prompt",
                receiverId: receiverId,
                messageId: uuidv4(),
              };

              const callResult = await this.chatSendMessage({
                ...callMessagePayload,
                meetLogId: meetlogResult._id,
                isParentThread: true,
              });

              await ChatRepository.emitCallLogMessageUpdated(
                chatResult,
                meetlogResult,
              );

              const messagePayload = {
                chatId: room,
                message: [
                  {
                    type: "paragraph",
                    children: [
                      {
                        text: `${startedUser?.name} has started a ${callType} call`,
                      },
                    ],
                  },
                ],
                attachments: [],
                senderId: "",
                messageType: "prompt",
                receiverId: receiverId,
                messageId: uuidv4(),
              };

              await this.chatSendMessage({
                ...messagePayload,
                meetLogId: meetlogResult._id,
                parentMsgId: callResult?.message?.messageId,
              });

              for (const rcId of chatResult.users) {
                const receiverSocketID = await CommonHelper.getSession(
                  rcId.uuid,
                );
                if (receiverSocketID) {
                  receiverSocketID?.forEach((socket: any) => {
                    if (socket?.socketId.length > 0) {
                      NatsController.publishEvent("socket.emitSocketId", {
                        socketId: socket?.socketId,
                        emitter: "chat-update",
                        payload: {
                          ...chatResult.toObject(),
                          mode: "chat-updated",
                        },
                      });
                    }
                  });
                }
              }
            }
          }

          if (event_type === "occupant_joined") {
            const jid = body["jid"].split("/")[1];

            if (jid !== "focus") {
              const meetlogResult = await MeetLogModel.findOne({
                chatId: room,
                isActive: true,
              });

              if (meetlogResult) {
                const chatResult = await ChatModel.findOne({
                  chatId: room,
                }).populate([
                  {
                    path: "lastMessage",
                    select: "message attachments createdAt senderId",
                  },
                ]);

                const receiverId = chatResult?.users.map((u) => u.uuid);
                const joinedUser = chatResult?.users.find((u) =>
                  u.jid?.includes(jid),
                );

                const startedBy = chatResult?.meetMetadata.startedBy;

                await MeetParticipantLogModel.findOneAndUpdate(
                  { jid, userUuid: joinedUser?.uuid, endAt: null },
                  {
                    meetLogId: meetlogResult._id,
                    chatId: room,
                    startAt: new Date(),
                    endAt: null,
                  },
                  { upsert: true, new: true },
                );

                const skipJoinMessage =
                  chatResult?.groupType === "CHAT" &&
                  joinedUser?.uuid === startedBy;

                if (joinedUser) {
                  if (!skipJoinMessage) {
                    const messagePayload = {
                      chatId: room,
                      message: [
                        {
                          type: "paragraph",
                          children: [
                            {
                              text: `${joinedUser?.name} joined the call`,
                            },
                          ],
                        },
                      ],
                      attachments: [],
                      senderId: "",
                      messageType: "prompt",
                      receiverId: receiverId,
                      messageId: uuidv4(),
                    };

                    const callResult = await MessageModel.findOne({
                      chatId: room,
                      meetLogId: meetlogResult._id,
                      isParentThread: true,
                    });

                    if (callResult) {
                      this.chatSendMessage({
                        ...messagePayload,
                        meetLogId: meetlogResult._id,
                        parentMsgId: callResult?.messageId,
                      });
                    }
                  }

                  if (chatResult) {
                    for (const rcId of chatResult.users) {
                      const receiverSocketID = await CommonHelper.getSession(
                        rcId.uuid,
                      );
                      if (receiverSocketID) {
                        receiverSocketID?.forEach((socket: any) => {
                          if (socket?.socketId.length > 0) {
                            NatsController.publishEvent("socket.emitSocketId", {
                              socketId: socket?.socketId,
                              emitter: "chat-update",
                              payload: {
                                ...chatResult.toObject(),
                                mode: "chat-updated",
                              },
                            });
                          }
                        });
                      }
                    }
                  }

                  if (chatResult && chatResult?.groupType === "MEETING") {
                    await MeetService.callMeetApi(
                      "meeting/ongoing-meeting-update",
                      "POST",
                      {
                        meetingId: room,
                        userId: joinedUser?.uuid,
                        name: joinedUser?.name || "",
                        email: joinedUser?.email || "",
                        extension: joinedUser?.extension || "",
                        type: joinedUser?.isGuest ? "GUEST" : "USER", //USER,AGENT,GUEST,ADMIN
                        source: joinedUser?.isGuest ? "EXTERNAL" : "INTERNAL", //INTERNAL,EXTERNAL
                        action: "join",
                      },
                    );
                  }
                }
              }
            }
          }

          if (event_type === "occupant_leaving") {
            const jid = body["jid"].split("/")[1];

            if (jid !== "focus") {
              const meetlogResult = await MeetLogModel.findOne({
                chatId: room,
              }).sort({ createdAt: -1 });

              //               console.log(
              //                 "ChatRepository ~ processProsodyEvents ~ occupant_leaving ~ meetlogResult:",
              //                 meetlogResult,
              //               );

              if (meetlogResult) {
                const participantLogResult =
                  await MeetParticipantLogModel.findOneAndUpdate(
                    { jid, endAt: null },
                    { endAt: new Date() },
                    { new: true },
                  );
                //                 console.log(
                //                   "ChatRepository ~ processProsodyEvents ~ participantLogResult:",
                //                   participantLogResult,
                //                 );

                if (participantLogResult) {
                  const activeMeetCount =
                    await MeetParticipantLogModel.countDocuments({
                      userUuid: participantLogResult.userUuid,
                      endAt: null,
                    });
                  //                   console.log(
                  //                     "ChatRepository ~ processProsodyEvents ~ occupant_leaving ~ activeMeetCount:",
                  //                     activeMeetCount,
                  //                   );

                  if (!activeMeetCount) {
                    /**initialize user.meet.status.update here*/
                    const updateObj = {
                      userUuid: participantLogResult.userUuid,
                      onCall: false,
                    };

                    NatsController.publishEvent(
                      "user.meet.status.update",
                      updateObj,
                    ).then((resp) => {
                      //                       console.log(
                      //                         "ChatRepository ~ processProsodyEvents ~ occupant_leaving ~ resp:",
                      //                         JSON.stringify(resp),
                      //                       );
                    });
                    /**initialize user.meet.status.update here*/

                    // await MeetService.callMeetApi(
                    //   "meeting/ongoing-meeting-update",
                    //   "POST",
                    //   {
                    //     meetingId: room,
                    //     userId: participantLogResult?.userUuid,
                    //     action: "leave",
                    //   },
                    // );

                    let result = await ChatModel.findOneAndUpdate(
                      { chatId: participantLogResult.chatId },
                      {
                        $set: { "users.$[user].callStatus": "idle" },
                        $pull: { "users.$[user].jid": jid },
                      },
                      {
                        arrayFilters: [
                          { "user.uuid": participantLogResult.userUuid },
                        ],
                        new: true,
                      },
                    ).populate([
                      {
                        path: "lastMessage",
                        select: "message attachments createdAt senderId",
                      },
                    ]);

                    if (result) {
                      if (result?.groupType === "MEETING") {
                        await MeetService.callMeetApi(
                          "meeting/ongoing-meeting-update",
                          "POST",
                          {
                            meetingId: room,
                            userId: participantLogResult?.userUuid,
                            action: "leave",
                          },
                        );
                      }

                      for (const rcId of result.users) {
                        const receiverSocketID = await CommonHelper.getSession(
                          rcId.uuid,
                        );
                        if (receiverSocketID) {
                          receiverSocketID?.forEach((socket: any) => {
                            if (socket?.socketId.length > 0) {
                              NatsController.publishEvent(
                                "socket.emitSocketId",
                                {
                                  socketId: socket?.socketId,
                                  emitter: "chat-update",
                                  payload: {
                                    ...result.toObject(),
                                    mode: "chat-updated",
                                  },
                                },
                              );

                              if (!result.isGroupChat) {
                                NatsController.publishEvent(
                                  "socket.emitSocketId",
                                  {
                                    socketId: socket?.socketId,
                                    emitter: "meet-end",
                                    payload: {
                                      chatId: participantLogResult.chatId,
                                    },
                                  },
                                );
                              }
                            }
                          });
                        }
                      }

                      const leavingUser: any = result.users.find(
                        (u) => u.uuid === participantLogResult.userUuid,
                      );
                      const receiverId = result.users.map((u) => u.uuid);

                      const messagePayload = {
                        chatId: room,
                        message: [
                          {
                            type: "paragraph",
                            children: [
                              {
                                text: `${leavingUser?.name || "User"} left the call`,
                              },
                            ],
                          },
                        ],
                        attachments: [],
                        senderId: "",
                        messageType: "prompt",
                        receiverId: receiverId,
                        messageId: uuidv4(),
                      };

                      const callResult = await MessageModel.findOne({
                        chatId: room,
                        meetLogId: meetlogResult._id,
                        isParentThread: true,
                      });

                      if (callResult) {
                        this.chatSendMessage({
                          ...messagePayload,
                          meetLogId: meetlogResult._id,
                          parentMsgId: callResult?.messageId,
                        });
                      }
                    } else {
                      let result = await ChatModel.findOneAndUpdate(
                        { chatId: participantLogResult.chatId },
                        {
                          $pull: {
                            "users.$[user].jid": jid,
                          },
                        },
                        {
                          arrayFilters: [
                            { "user.uuid": participantLogResult.userUuid },
                          ],
                          new: true,
                        },
                      ).populate([
                        {
                          path: "lastMessage",
                          select: "message attachments createdAt senderId",
                        },
                      ]);

                      if (result) {
                        for (const rcId of result.users) {
                          const receiverSocketID =
                            await CommonHelper.getSession(rcId.uuid);
                          if (receiverSocketID) {
                            receiverSocketID?.forEach((socket: any) => {
                              if (socket?.socketId.length > 0) {
                                NatsController.publishEvent(
                                  "socket.emitSocketId",
                                  {
                                    socketId: socket?.socketId,
                                    emitter: "chat-update",
                                    payload: {
                                      ...result.toObject(),
                                      mode: "chat-updated",
                                    },
                                  },
                                );
                                if (!result.isGroupChat) {
                                  NatsController.publishEvent(
                                    "socket.emitSocketId",
                                    {
                                      socketId: socket?.socketId,
                                      emitter: "meet-end",
                                      payload: {
                                        chatId: participantLogResult.chatId,
                                      },
                                    },
                                  );
                                }
                              }
                            });
                          }
                        }
                      }
                    }
                  }
                }
              } else {
                const participantLogResult =
                  await MeetParticipantLogModel.findOneAndUpdate(
                    { jid, endAt: null },
                    { endAt: new Date() },
                    { new: true },
                  );

                const result = await ChatModel.findOneAndUpdate(
                  { "users.jid": jid },
                  {
                    $pull: { "users.$.jid": jid },
                    $set: { "users.$[user].callStatus": "idle" },
                  },
                  {
                    arrayFilters: [{ "user.jid": { $size: 0 } }],
                    new: true,
                  },
                ).populate([
                  {
                    path: "lastMessage",
                    select: "message attachments createdAt senderId",
                  },
                ]);

                if (result) {
                  for (const rcId of result.users) {
                    const receiverSocketID = await CommonHelper.getSession(
                      rcId.uuid,
                    );
                    if (receiverSocketID) {
                      receiverSocketID?.forEach((socket: any) => {
                        if (socket?.socketId.length > 0) {
                          NatsController.publishEvent("socket.emitSocketId", {
                            socketId: socket?.socketId,
                            emitter: "chat-update",
                            payload: {
                              ...result.toObject(),
                              mode: "chat-updated",
                            },
                          });
                        }
                      });
                    }
                  }
                }

                if (participantLogResult) {
                  const activeMeetCount =
                    await MeetParticipantLogModel.countDocuments({
                      userUuid: participantLogResult.userUuid,
                      endAt: null,
                    });
                  //                   console.log(
                  //                     "ChatRepository ~ processProsodyEvents ~ occupant_leaving ~ activeMeetCount:",
                  //                     activeMeetCount,
                  //                   );

                  if (!activeMeetCount) {
                    /**initialize user.meet.status.update here*/
                    const updateObj = {
                      userUuid: participantLogResult.userUuid,
                      onCall: false,
                    };

                    NatsController.publishEvent(
                      "user.meet.status.update",
                      updateObj,
                    ).then((resp) => {
                      //                       console.log(
                      //                         "ChatRepository ~ processProsodyEvents ~ occupant_leaving ~ resp:",
                      //                         JSON.stringify(resp),
                      //                       );
                    });
                    /**initialize user.meet.status.update here*/

                    if (result) {
                      if (result?.groupType === "MEETING") {
                        await MeetService.callMeetApi(
                          "meeting/ongoing-meeting-update",
                          "POST",
                          {
                            meetingId: room,
                            userId: participantLogResult?.userUuid,
                            action: "leave",
                          },
                        );
                      }
                    }
                  }
                }
              }
            }
          }

          if (event_type === "room_destroyed") {
            const chatResult = await ChatModel.findOneAndUpdate(
              { chatId: room },
              {
                $set: {
                  meetMetadata: {
                    onCall: false,
                    startedAt: null,
                    startedBy: null,
                    callType: null,
                  },
                },
                "users.$[].jid": [],
                "users.$[].callStatus": "idle",
              },
            );

            const meetlogResult: any = await MeetLogModel.findOneAndUpdate(
              { chatId: room, isActive: true },
              { isActive: false, endAt: new Date() },
              { new: true },
            );

            if (chatResult) {
              await ChatRepository.emitCallLogMessageUpdated(
                chatResult,
                meetlogResult,
              );

              /**if required then call video-meet api here*/
              if (chatResult?.groupType === "MEETING") {
                const messageResult = await MessageModel.findOne({
                  messageType: "event",
                  "event.meetingId": room,
                }).lean();

                if (messageResult) {
                  await ChatRepository.chatUpdateMessage({
                    ...messageResult,
                    socketUser: { uuid: messageResult?.senderId },
                    event: {
                      ...messageResult.event,
                      status: eventStatus.COMPLETED,
                    },
                  });
                }

                await MeetService.callMeetApi(
                  "meeting/ongoing-meeting-update",
                  "POST",
                  {
                    meetingId: room,
                    action: "end",
                  },
                );
              }
              /**if required then call video-meet api here*/

              for (const obj of chatResult.users) {
                if (obj.isGuest) {
                  await ChatRepository.chatDeclineWaitingRoom({
                    chatId: room,
                    userID: obj.uuid,
                  });
                }
              }

              const receiverId = chatResult.users.map((u) => u.uuid);

              const messagePayload = {
                chatId: room,
                message: [
                  {
                    type: "paragraph",
                    children: [
                      {
                        text: `Call ended`,
                      },
                    ],
                  },
                ],
                attachments: [],
                senderId: "",
                messageType: "prompt",
                receiverId: receiverId,
                messageId: uuidv4(),
              };

              const callResult = await MessageModel.findOne({
                chatId: room,
                meetLogId: meetlogResult._id,
                isParentThread: true,
              });

              if (callResult) {
                this.chatSendMessage({
                  ...messagePayload,
                  meetLogId: meetlogResult._id,
                  parentMsgId: callResult?.messageId,
                });
              }

              await sleep(1000);

              let result: any = await ChatModel.findOne({
                chatId: room,
              }).populate({
                path: "lastMessage",
                select: "message attachments createdAt senderId",
              });

              result.users.forEach(async (rcId: any) => {
                const receiverSocketID = await CommonHelper.getSession(
                  rcId.uuid,
                );
                if (receiverSocketID) {
                  receiverSocketID?.forEach((socket: any) => {
                    if (socket?.socketId.length > 0) {
                      NatsController.publishEvent("socket.emitSocketId", {
                        socketId: socket?.socketId,
                        emitter: "chat-update",
                        payload: { ...result.toObject(), mode: "chat-updated" },
                      });
                    }
                  });
                }
              });
            }
          }
        }
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ processProsodyEvents - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async processRecordingFile(req: any): Promise<any> {
    try {
      //       console.log("ChatRepository ~ processRecordingFile ~ request:", req);

      let { room, file_name, size, duration } = req;

      //       console.log("ChatRepository ~ processRecordingFile ~ room-1:", room);
      room = room.replace(/^(dev_|qa_|live_)/, "");
      //       console.log("ChatRepository ~ processRecordingFile ~ room-2:", room);

      const chatResult = await ChatModel.findOne({ chatId: room });

      if (chatResult) {
        const senderId = chatResult.users[0].uuid;
        const receiverId = chatResult.users
          .filter((u) => u.uuid !== senderId)
          .map((u) => u.uuid);

        const messagePayload = {
          chatId: room,
          message: [
            {
              type: "paragraph",
              children: [
                {
                  text: "Received new recording",
                },
              ],
            },
          ],
          attachments: [
            {
              fileName: "recording.mp4",
              serverFileName: file_name,
              type: "video/mp4",
              size: size,
              duration: duration,
            },
          ],
          senderId: "8a175e67-5297-4f49-92bb-84237e6bebf9",
          messageType: "recording",
          receiverId: receiverId,
          messageId: uuidv4(),
        };

        this.chatSendMessage(messagePayload);
      }

      return;
    } catch (err) {
      console.error("ChatRepository ~ processRecordingFile - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatAiAccept(req: any): Promise<any> {
    try {
      const { chatId, socketUser } = req;

      const isExistChat = await ChatModel.exists({ chatId });
      if (isExistChat) {
        throw Error(`This Chat is already exist`);
      }

      // try {
      //   const result = await AIApiService.getCallAIProcess(
      //     `/api/agent/session/get/id?token=${req?.token}&sessionId=${chatId}`,
      //   );

      //   if (Array.isArray(result?.messages) && result.messages.length > 0) {
      //     const sortedMessages = result.messages.sort(
      //       (a: any, b: any) =>
      //         new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      //     );

      //     const messagesToInsert = sortedMessages.map((obj) => ({
      //       chatId: req?.chatId,
      //       message: [
      //         {
      //           type: "paragraph",
      //           children: [
      //             {
      //               text: obj?.data || "",
      //             },
      //           ],
      //         },
      //       ],
      //       attachments: [],
      //       senderId: obj?.role === "bot" ? "AI-Bot" : obj?.sessionId,
      //       receiverId: obj?.role === "bot" ? obj?.sessionId : "AI-Bot",
      //       messageId: obj?._id,
      //       createdAt: new Date(obj?.createdAt),
      //       isReplied: false,
      //     }));

      //     await MessageModel.insertMany(messagesToInsert, { ordered: true });
      //   }
      // } catch (error) {
      //   console.error("ChatRepository ~ chatAiAccept - error:", error);
      // }

      NatsController.publishEvent("socket.emitRoom", {
        socketId: req?.domain,
        emitter: "ai-chat-accept",
        payload: { chatId: req?.chatId },
      });

      await ChatBotRequestModel.updateOne(
        { chatId },
        {
          $set: {
            status: "accepted",
            acceptedAt: new Date(),
            acceptedBy: socketUser?.uuid,
            "users.$[u].status": "accepted",
          },
        },
        {
          arrayFilters: [{ "u.id": socketUser?.uuid }],
        },
      );

      ChatRepository.chatCreate({
        ...req,
        isGroupChat: false,
        groupType: "AI",
      });

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatAiAccept - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatAiDecline(req: any): Promise<any> {
    try {
      const { chatId, socketUser } = req;

      const result = await ChatBotRequestModel.findOneAndUpdate(
        { chatId },
        {
          $set: {
            "users.$[u].status": "declined",
          },
        },
        {
          arrayFilters: [{ "u.id": socketUser?.uuid }],
          new: true,
        },
      );

      if (
        result &&
        result.users.length > 0 &&
        result.users.every((u) => u.status === "declined")
      ) {
        await ChatBotRequestModel.updateOne(
          { chatId },
          { $set: { status: "abandoned" } },
        );

        NatsController.publishEvent("socket.emitSocketId", {
          socketId: chatId,
          emitter: "bot-chat-abandoned",
          payload: { chatId: req?.chatId },
        });
      }

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketUser?.uuid,
        emitter: "ai-chat-decline",
        payload: { chatId: req?.chatId, status: "declined" },
      });

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatAiAccept - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatEndConversation(req: any): Promise<any> {
    try {
      const { chatId, socketUser } = req;

      const botResult = await ChatBotRequestModel.findOneAndUpdate(
        { chatId, status: { $in: ["accepted", "pending"] } },
        [
          {
            $set: {
              status: {
                $cond: [{ $eq: ["$status", "accepted"] }, "ended", "abandoned"],
              },
              endedAt: "$$NOW",
              endedBy: socketUser?.uuid || null,
            },
          },
        ],
        {
          new: true,
        },
      );

      if (botResult?.status === "ended") {
        const result = await ChatModel.findOneAndUpdate(
          { chatId },
          { isEnded: true, endedAt: new Date(), endedBy: socketUser?.uuid },
          { new: true },
        ).populate([
          {
            path: "lastMessage",
            select: "message attachments createdAt senderId",
          },
        ]);

        if (result) {
          result.users.forEach(async (rcId) => {
            const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
            if (receiverSocketID) {
              receiverSocketID?.forEach((socket: any) => {
                if (socket?.socketId.length > 0) {
                  NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socket?.socketId,
                    emitter: "chat-update",
                    payload: { ...result.toObject(), mode: "chat-updated" },
                  });
                }
              });
            }
          });
        }
      } else {
        const receiverSocketId = botResult?.users.map((user: any) => user.id);

        NatsController.publishEvent("socket.emitSocketId", {
          socketId: receiverSocketId,
          emitter: "ai-chat-abandoned",
          payload: { chatId, status: "abandoned" },
        });
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatAiAccept - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatBotRequest(req: any): Promise<any> {
    try {
      const {
        chatId,
        companyUuid,
        agentId,
        integrationId,
        token,
        email,
        phone,
        name,
        data,
      } = req;
      const requestData =
        data && typeof data === "object" && !Array.isArray(data)
          ? { ...data }
          : {};
      const transcript = Array.isArray(requestData.transcript)
        ? requestData.transcript
        : [];
      delete requestData.transcript;
      const requestPhone = String(phone || requestData.phone || "").trim();
      if (requestPhone) requestData.phone = requestPhone;

      const isExistChat = await ChatModel.exists({ chatId });

      if (!isExistChat) {
        try {
          let messagesToInsert: any[] = [];

          if (transcript.length > 0) {
            messagesToInsert = transcript
              .map((obj: any, index: number) => {
                const role = String(obj?.role || "")
                  .trim()
                  .toLowerCase();
                const text = String(
                  obj?.data || obj?.text || obj?.content || "",
                ).trim();

                if (!role || !text) return null;

                const isAssistant = ["assistant", "bot", "ai"].includes(role);

                return {
                  chatId: req?.chatId,
                  message: [
                    {
                      type: "paragraph",
                      children: [
                        {
                          text,
                        },
                      ],
                    },
                  ],
                  attachments: [],
                  senderId: isAssistant ? "AI-Bot" : chatId,
                  receiverId: isAssistant ? [chatId] : ["AI-Bot"],
                  messageId: String(obj?.messageId || obj?._id || uuidv4()),
                  createdAt: new Date(
                    obj?.createdAt || obj?.at || Date.now() + index,
                  ),
                  isReplied: false,
                };
              })
              .filter(Boolean);
          } else {
            const url = `/api/agent/session/get/id?token=${req?.token}&sessionId=${chatId}`;
            const result = await AIApiService.getCallAIProcess(url);

            messagesToInsert = Array.isArray(result?.messages)
              ? result.messages
              : [];

            messagesToInsert = messagesToInsert
              .sort(
                (a: any, b: any) =>
                  new Date(a.createdAt).getTime() -
                  new Date(b.createdAt).getTime(),
              )
              .map((obj: any) => ({
                chatId: req?.chatId,
                message: [
                  {
                    type: "paragraph",
                    children: [
                      {
                        text: obj?.data || "",
                      },
                    ],
                  },
                ],
                attachments: [],
                senderId: obj?.role === "bot" ? "AI-Bot" : obj?.sessionId,
                receiverId: obj?.role === "bot" ? obj?.sessionId : "AI-Bot",
                messageId: obj?._id,
                createdAt: new Date(obj?.createdAt),
                isReplied: false,
              }));
          }

          if (messagesToInsert.length > 0) {
            await MessageModel.insertMany(messagesToInsert, { ordered: true });
          }
        } catch (error) {
          console.error("ChatRepository ~ chatBotRequest - error:", error);
        }

        const users: ChatUser[] = req?.users
          .filter((id: string) => id !== null && id !== undefined)
          .map((id: string | number) => ({
            id: String(id),
            status: "pending",
          }));

        const requestResult: any = await ChatBotRequestModel.create({
          chatId,
          companyUuid,
          agentId,
          integrationId,
          token,
          email: email || "",
          phone: requestPhone,
          name: name || "",
          users,
          status: "pending",
          data: requestData,
        });

        const natsPayload = {
          chatId,
          token,
          status: requestResult?.status,
          users: {
            uuid: chatId,
            email,
            phone: requestPhone,
            name,
            extension: "",
            isGuest: true,
            data: requestData,
          },
          createdAt: requestResult?.createdAt,
        };

        NatsController.publishEvent("socket.emitSocketId", {
          socketId: req?.users,
          emitter: "ai-chat-request",
          payload: natsPayload,
        });
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatAiAccept - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatBotRequestList(req: any): Promise<any> {
    try {
      const { userID, socketId } = req;

      const result = await ChatBotRequestModel.find({
        status: { $in: ["pending", "abandoned"] },
        users: {
          $elemMatch: {
            id: userID,
            status: { $in: ["pending", "declined"] },
          },
        },
      })
        .sort({ createdAt: -1 })
        .lean();

      const formattedResult = result.map((doc: any) => {
        const requestUser = Array.isArray(doc?.users)
          ? doc.users.find((item: any) => item?.id === userID)
          : null;
        const status =
          requestUser?.status === "declined" ? "declined" : doc?.status;

        return {
          chatId: doc?.chatId,
          token: doc?.token || "",
          status,
          users: {
            uuid: doc?.chatId,
            email: doc?.email || "",
            phone: doc?.phone || doc?.data?.phone || "",
            name: doc?.name || "",
            extension: doc?.extension || "",
            isGuest: true,
            data: doc?.data || {},
          },
          createdAt: doc?.createdAt,
        };
      });

      NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketId,
        emitter: "ai-chat-request-list",
        payload: formattedResult,
      });

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatBotRequestList - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatTranscribeDetail(req: any): Promise<any> {
    try {
      req.room = req.room.replace(/^(dev_|qa_|live_)/, "");

      const result = await ChatModel.findOne({ chatId: req?.room });
      if (result) {
        result.users.forEach(async (rcId) => {
          const receiverSocketID = await CommonHelper.getSession(rcId.uuid);
          if (receiverSocketID) {
            receiverSocketID?.forEach((socket: any) => {
              if (socket?.socketId.length > 0) {
                NatsController.publishEvent("socket.emitSocketId", {
                  socketId: socket?.socketId,
                  emitter: "transcribe-detail",
                  payload: req,
                });
              }
            });
          }
        });
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatTranscribeDetail - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatTaskUpdate(req: any): Promise<any> {
    try {
      const messageResult = await MessageModel.findOne({
        messageType: "task",
        "task.taskId": req?.taskId,
      }).lean();

      if (messageResult) {
        if (req?.action === "delete") {
          ChatRepository.chatDeleteMessage({
            messageId: messageResult?.messageId,
            senderId: messageResult?.senderId,
            receiverId: messageResult?.receiverId,
            chatId: messageResult?.chatId,
            socketUser: { uuid: messageResult?.senderId },
          });
        } else if (req?.action === "update") {
          await ChatRepository.chatUpdateMessage({
            ...messageResult,
            socketUser: { uuid: messageResult?.senderId },
            task: {
              taskId: req?.taskId,
              name: req?.name,
              startTime: req?.startTime,
              timezone: req?.timezone,
            },
          });
        }
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatTaskUpdate - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async chatEventUpdate(req: any): Promise<any> {
    try {
      const messageResult = await MessageModel.findOne({
        messageType: "event",
        "event.meetingId": req?.meetingId,
      }).lean();

      if (messageResult) {
        if (req?.action === "delete") {
          ChatRepository.chatDeleteMessage({
            messageId: messageResult?.messageId,
            senderId: messageResult?.senderId,
            receiverId: messageResult?.receiverId,
            chatId: messageResult?.chatId,
            socketUser: { uuid: messageResult?.senderId },
          });
        } else if (req?.action === "update") {
          await ChatRepository.chatUpdateMessage({
            ...messageResult,
            socketUser: { uuid: messageResult?.senderId },
            event: {
              meetingId: req?.meetingId,
              name: req?.name,
              duration: req?.duration,
              startTime: req?.startTime,
              timezone: req?.timezone,
              status: req?.status,
            },
          });
        }
      }

      return true;
    } catch (err) {
      console.error("ChatRepository ~ chatEventUpdate - err:", err);
      ChatRepository.throwRepositoryError(err);
    }
  }

  public static async userMeetingParticipantUpdate(
    req: any,
  ): Promise<object | Array<Object>> {
    try {
      let { jid, meetingId, userUuid } = req;
      const addMeetingParticipant: any = await MeetParticipantLogModel.create({
        jid: jid,
        chatId: meetingId,
        userUuid: userUuid,
      });
      return addMeetingParticipant;
    } catch (error: any) {
      ChatRepository.throwRepositoryError(error);
    }
  }
}
