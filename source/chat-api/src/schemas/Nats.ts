import { ChatActivity } from "@/models/request/IChatActivityAttributes";
import Joi from "joi";

const hasVisibleMessageContent = (message: any): boolean => {
  if (typeof message === "string") {
    return message.trim().length > 0;
  }

  if (Array.isArray(message)) {
    return message.some((item) => hasVisibleMessageContent(item));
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
      return hasVisibleMessageContent(message.children);
    }
  }

  return false;
};

const validateSendMessagePayload = (value: any, helpers: Joi.CustomHelpers) => {
  const hasAttachment = Array.isArray(value?.attachments)
    ? value.attachments.length > 0
    : Boolean(value?.attachments);
  const hasVisiblePayload =
    hasVisibleMessageContent(value?.message) ||
    hasAttachment ||
    Boolean(value?.gif) ||
    Boolean(value?.poll) ||
    Boolean(value?.event) ||
    Boolean(value?.task);

  if (!hasVisiblePayload) {
    return helpers.error("any.empty");
  }

  return value;
};

export const natsSchemas: Record<string, Joi.ObjectSchema> = {
  /**chat.send.message */
  "chat.send.message": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
    message: Joi.any().required().messages({
      "any.required": "message is required.",
    }),
    parentMsgId: Joi.string().trim().optional(),
    threadId: Joi.string().trim().optional(),
    // receiverId: Joi.array()
    //     .items(Joi.string().trim().required())
    //     // .min(1)
    //     .required()
    //     .messages({
    //         "any.required": "receiverId is required.",
    //         "array.base": "receiverId must be an array.",
    //         "array.min": "receiverId cannot be empty.",
    //         "string.base": "Each receiverId must be a string."
    //     }),
    receiverId: Joi.array()
      .items(Joi.string().trim()) // items must be strings, but not required
      .required() // array itself must exist
      .messages({
        "any.required": "receiverId is required.",
        "array.base": "receiverId must be an array.",
        "string.base": "Each receiverId must be a string.",
      }),
  })
    .unknown(true)
    .custom(validateSendMessagePayload)
    .messages({
      "any.empty": "message body cannot be empty.",
    }),
  /**chat.fetch.chat */
  "chat.fetch.chat": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.fetch.agent.chat */
  "chat.fetch.agent.chat": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.create.new.chat */
  "chat.create.new.chat": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.update.channel */
  "chat.update.channel": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required",
    }),
    name: Joi.string().trim().required().messages({
      "any.required": "name is required",
    }),
    description: Joi.string().allow(""),
    message: Joi.string().allow(""),
    privacy_settings: Joi.string()
      .default("private")
      .valid("public", "private", "anyone_can_join")
      .optional()
      .messages({
        "any.only":
          "privacy_settings must be either 'public' or 'private' or 'anyone_can_join'",
        "any.required": "privacy_settings are required",
      }),
    permissions: Joi.object()
      .pattern(
        Joi.string(),
        Joi.object({
          key: Joi.string()
            .valid("only-admin", "everyone", "custom")
            .required()
            .messages({
              "any.required": "permissions key is required",
              "any.only":
                "permissions key must be 'only-admin', 'everyone', or 'custom'",
            }),
          value: Joi.array()
            .items(Joi.string())
            .required()
            .default([])
            .when("key", {
              is: "custom",
              then: Joi.array().items(Joi.string()).min(1).required(),
            })
            .messages({
              "array.base": "Value must be an array",
              "array.min":
                "Value must contain at least one user when key is custom",
              "any.required": "Value is required",
            }),
        }),
      )
      .required()
      .messages({
        "object.base": "permissions must be an object",
        "any.required": "permissions are required",
      }),
  }).unknown(true),
  /**chat.delete.channel */
  "chat.delete.channel": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.get.chat.messages */
  "chat.get.chat.messages": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().optional().messages({
      "any.required": "userID is required.",
    }),
    userId: Joi.string().trim().optional().messages({
      "any.required": "userId is required.",
    }),
  })
    .or("userID", "userId")
    .unknown(true),
  /**chat.get.pinned.chats */
  "chat.get.pinned.chats": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    socketId: Joi.string().trim().optional(),
  }).unknown(true),
  /**chat.get.next.chat.messages */
  "chat.get.next.chat.messages": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.handle.unread */
  "chat.handle.unread": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userId: Joi.string().trim().required().messages({
      "any.required": "userId is required.",
    }),
    type: Joi.string().trim().required().valid("read", "unread").messages({
      "any.required": "type is required.",
      "any.only": `Type must be either read or unread`,
    }),
  }).unknown(true),
  /**chat.typing */
  "chat.typing": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
  }).unknown(true),
  /**chat.delete.message */
  "chat.delete.message": Joi.object({
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.revert.chat */
  "chat.revert.chat": Joi.object({
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.delete.chat */
  "chat.delete.chat": Joi.object({
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.destroy.chat */
  "chat.destroy.chat": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.add.to.fav */
  "chat.add.to.fav": Joi.object({
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.update.message */
  "chat.update.message": Joi.object({
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
    // senderId: Joi.string().trim().required().messages({
    //   "any.required": "senderId is required.",
    // }),
    // receiverId: Joi.array()
    //   .items(Joi.string().trim().required())
    //   .min(1)
    //   .required()
    //   .messages({
    //     "any.required": "receiverId is required.",
    //     "array.base": "receiverId must be an array.",
    //     "array.min": "receiverId cannot be empty.",
    //     "string.base": "Each receiverId must be a string.",
    //   }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    message: Joi.array()
      .items(
        Joi.object({
          type: Joi.string().trim().required().messages({
            "any.required": "Message type is required",
            "string.base": "Message type must be a string",
          }),
          children: Joi.array().items(Joi.any()).required().messages({
            "any.required": "Message children are required",
            "array.base": "Message children must be an array",
          }),
        }).unknown(true),
      )
      .min(1)
      .required()
      .messages({
        "array.base": "Message must be an array of objects.",
        "array.min": "Message cannot be empty.",
        "any.required": "Message is required.",
      }),
    // message: Joi.any().required().messages({
    //     "any.required": "message is required."
    // }),
  }).unknown(true),
  /**chat.pin.conversation */
  "chat.pin.conversation": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().optional().messages({
      "any.required": "userID is required.",
    }),
    type: Joi.string().trim().required().messages({
      "any.required": "type is required.",
    }),
  }).unknown(true),
  /**chat.pin.message */
  "chat.pin.message": Joi.object({
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    type: Joi.string().trim().required().messages({
      "any.required": "type is required.",
    }),
  }).unknown(true),
  /**chat.pin.folder */
  "chat.pin.folder": Joi.object({
    folderId: Joi.string().trim().required().messages({
      "any.required": "folderId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    type: Joi.string().trim().required().messages({
      "any.required": "type is required.",
    }),
  }).unknown(true),
  /**chat.pin.folder.attachment */
  "chat.pin.folder.attachment": Joi.object({
    folderId: Joi.string().trim().required().messages({
      "any.required": "folderId is required.",
    }),
    filename: Joi.string().trim().required().messages({
      "any.required": "filename is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    type: Joi.string().trim().required().messages({
      "any.required": "type is required.",
    }),
  }).unknown(true),
  /**chat.pin.note */
  "chat.pin.note": Joi.object({
    noteId: Joi.string().trim().required().messages({
      "any.required": "noteId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    type: Joi.string().trim().required().messages({
      "any.required": "type is required.",
    }),
  }).unknown(true),
  /**chat.react.on.message */
  "chat.react.on.message": Joi.object({
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.create.folder */
  "chat.create.folder": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    creatorId: Joi.string().trim().required().messages({
      "any.required": "creatorId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    folderName: Joi.string().trim().required().messages({
      "any.required": "folderName is required.",
    }),
  }).unknown(true),
  /**chat.delete.folder */
  "chat.delete.folder": Joi.object({
    folderId: Joi.string().trim().required().messages({
      "any.required": "folderId is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
  }).unknown(true),
  /**chat.update.folder */
  "chat.update.folder": Joi.object({
    folderId: Joi.string().trim().required().messages({
      "any.required": "folderId is required.",
    }),
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
    filename: Joi.string().trim().required().messages({
      "any.required": "filename is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
  }).unknown(true),
  /**chat.get.folders.by.chat.id */
  "chat.get.folders.by.chat.id": Joi.object({
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.create.note */
  "chat.create.note": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    creatorId: Joi.string().trim().required().messages({
      "any.required": "creatorId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    title: Joi.string().trim().required().messages({
      "any.required": "title is required.",
    }),
    noteData: Joi.required().messages({
      "any.required": "noteData is required.",
      "object.base": "noteData must be an object.",
    }),
  }).unknown(true),
  /**chat.delete.note */
  "chat.delete.note": Joi.object({
    noteId: Joi.string().trim().required().messages({
      "any.required": "noteId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.update.note */
  "chat.update.note": Joi.object({
    noteId: Joi.string().trim().required().messages({
      "any.required": "noteId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array().items(Joi.string().trim()).required().messages({
      "any.required": "receiverId is required.",
      "array.base": "receiverId must be an array.",
      "string.base": "Each receiverId must be a string.",
    }),
    title: Joi.string().trim().required().messages({
      "any.required": "title is required.",
    }),
    noteData: Joi.required().messages({
      "any.required": "noteData is required.",
      "object.base": "noteData must be an object.",
    }),
  }).unknown(true),
  /**chat.get.note.by.chat.id */
  "chat.get.note.by.chat.id": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
  }).unknown(true),
  /**chat.make.call */
  "chat.make.call": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    companyUuid: Joi.string().trim().required().messages({
      "any.required": "companyUuid is required.",
    }),
    callType: Joi.string().trim().required().messages({
      "any.required": "callType is required.",
    }),
    siteId: Joi.string().trim().required().messages({
      "any.required": "siteId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array()
      .items(Joi.string().trim().required())
      .min(1)
      .required()
      .messages({
        "any.required": "receiverId is required.",
        "array.base": "receiverId must be an array.",
        "array.min": "receiverId cannot be empty.",
        "string.base": "Each receiverId must be a string.",
      }),
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
    users: Joi.string().trim().required().messages({
      "any.required": "users is required.",
      "array.base": "users must be an array.",
      "array.min": "users cannot be empty.",
    }),
    sessionId: Joi.string().trim().required().messages({
      "any.required": "sessionId is required.",
    }),
  }).unknown(true),
  /**chat.update.call */
  "chat.update.call": Joi.object({
    callId: Joi.string().trim().required().messages({
      "any.required": "callId is required.",
    }),
    callStatus: Joi.string().trim().required().messages({
      "any.required": "callStatus is required.",
    }),
    callType: Joi.string().trim().required().messages({
      "any.required": "callType is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    senderId: Joi.string().trim().required().messages({
      "any.required": "senderId is required.",
    }),
    receiverId: Joi.array()
      .items(Joi.string().trim().required())
      .min(1)
      .required()
      .messages({
        "any.required": "receiverId is required.",
        "array.base": "receiverId must be an array.",
        "array.min": "receiverId cannot be empty.",
        "string.base": "Each receiverId must be a string.",
      }),
    users: Joi.string().trim().required().messages({
      "any.required": "users is required.",
      "array.base": "users must be an array.",
      "array.min": "users cannot be empty.",
    }),
    sessionId: Joi.string().trim().required().messages({
      "any.required": "sessionId is required.",
    }),
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
    message: Joi.string().trim().required().messages({
      "any.required": "message is required.",
    }),
  }).unknown(true),
  /**chat.activity.list */
  "chat.activity.list": Joi.object({
    type: Joi.string()
      .trim()
      .valid(...Object.values(ChatActivity))
      .optional()
      .messages({
        "any.only": `Type must be either ${Object.values(ChatActivity).join(", ")}`,
        "any.required": "Type is required",
        "string.empty": "Type cannot be empty",
      }),
    userID: Joi.string().trim().optional().messages({
      "any.required": "userID is required.",
    }),
    page: Joi.number().integer().optional().messages({
      "any.required": "Page is required",
      "number.base": "Page must be a number",
      "number.min": "Page must be at least 1",
    }),
    limit: Joi.number().integer().optional().messages({
      "any.required": "Limit is required",
      "number.base": "Limit must be a number",
      "number.min": "Limit must be at least 1",
    }),
    sort: Joi.object({
      key: Joi.string().trim().optional(),
      desc: Joi.boolean().optional().messages({
        "string.base": "Sort order must be a string",
        "any.only": "Sort order must be either ASC or DESC",
      }),
    })
      .optional()
      .messages({
        "object.base": "Sort must be an object",
      }),
  }).unknown(true),
  /**chat.activity.count */
  "chat.activity.count": Joi.object({
    userID: Joi.string().trim().optional().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.thread.list */
  "chat.thread.list": Joi.object({
    parentMsgId: Joi.string().trim().required().messages({
      "any.required": "parentMsgId is required.",
    }),
  }).unknown(true),
  /* chat.update.member.from.channel */
  "chat.update.member.from.channel": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "parentMsgId is required.",
    }),
    members: Joi.array()
      .items(Joi.any().required())
      .min(1)
      .optional()
      .messages({
        "array.base": "members must be an array.",
        "array.min": "members cannot be empty.",
        "string.base": "Each member must be a string.",
      }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    name: Joi.string().trim().optional().messages({
      "any.required": "userID must be string.",
    }),
    action: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.search.message */
  "chat.search.message": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    keyword: Joi.string().trim().required().messages({
      "any.required": "keyword is required.",
    }),
  }).unknown(true),
  /**nats-meet-initiate */
  "chat.meet.initiate": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    callType: Joi.string()
      .trim()
      .valid("audio", "video")
      .empty("")
      .default("video")
      .messages({
        "any.only": "callType must be either 'audio' or 'video'.",
      }),
  }).unknown(true),
  /**chat.meet.terminate */
  "chat.meet.terminate": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.meet.invite */
  "chat.meet.invite": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    receiverId: Joi.string().trim().required().messages({
      "any.required": "receiverId is required.",
    }),
    callType: Joi.string()
      .trim()
      .valid("audio", "video")
      .empty("")
      .default("video")
      .messages({
        "any.only": "callType must be either 'audio' or 'video'.",
      }),
  }).unknown(true),
  /**chat.meet.invite.accept */
  "chat.meet.invite.accept": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.meet.invite.decline */
  "chat.meet.invite.decline": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.meet.end */
  "chat.meet.end": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.meet.leave */
  "chat.meet.leave": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.meet.invite.missed */
  "chat.meet.invite.missed": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.update.chat.name */
  "chat.update.chat.name": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    name: Joi.string().trim().required().messages({
      "any.required": "name is required.",
    }),
  }).unknown(true),
  /**chat.activity.create */
  "chat.activity.create": Joi.object({
    fromUUID: Joi.string().trim().required().messages({
      "any.required": "fromUUID is required.",
    }),
    toUUID: Joi.string().trim().required().messages({
      "any.required": "toUUID is required.",
    }),
    activity: Joi.object().required().messages({
      "any.required": "activity is required.",
      "object.base": "activity must be an object.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    companyId: Joi.string().trim().required().messages({
      "any.required": "companyId is required.",
    }),
    type: Joi.string().trim().required().messages({
      "any.required": "type is required.",
    }),
  }).unknown(true),
  /**chat.activity.status */
  "chat.activity.status": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    type: Joi.string().trim().messages({
      "any.required": "type is required.",
    }),
    activityID: Joi.string().trim().messages({
      "any.required": "activityID is required.",
    }),
  })
    .xor("type", "activityID")
    .unknown(true),
  /**chat.toggle.sub.admin */
  "chat.toggle.sub.admin": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    subAdminID: Joi.string().trim().messages({
      "any.required": "subAdminID is required.",
    }),
  }).unknown(true),
  /**chat.update.group.image */
  "chat.update.group.image": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    avatar: Joi.string().trim().messages({
      "any.required": "avatar is required.",
    }),
  }).unknown(true),
  /**chat.remove.group.image */
  "chat.remove.group.image": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.recent.meeting */
  "chat.recent.meeting": Joi.object({
    userID: Joi.string().trim().optional().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.recent.task */
  "chat.recent.task": Joi.object({
    userID: Joi.string().trim().optional().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.create.event.channel */
  "chat.create.event.channel": Joi.object({}).unknown(true),
  /**chat.update.user-data */
  "chat.update.user-data": Joi.object({
    domain: Joi.string().trim().required().messages({
      "any.required": "domain is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    name: Joi.string().trim().required().messages({
      "any.required": "name is required.",
    }),
    email: Joi.string().trim().required().messages({
      "any.required": "email is required.",
    }),
    extension: Joi.string().trim().required().messages({
      "any.required": "extension is required.",
    }),
  }).unknown(true),
  /**chat.manage.mute */
  "chat.manage.mute": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    mute: Joi.boolean().required().messages({
      "any.required": "mute is required.",
      "boolean.base": "mute must be a boolean.",
    }),
  }).unknown(true),
  /**chat.exit.group */
  "chat.exit.group": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.message.seen.list */
  "chat.message.seen.list": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    messageId: Joi.string().trim().required().messages({
      "any.required": "messageId is required.",
    }),
  }).unknown(true),
  /**chat.leave.before.join */
  "chat.leave.before.join": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.user.kicked */
  "chat.user.kicked": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.user.left */
  "chat.user.left": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.global.search */
  "chat.global.search": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    category: Joi.string()
      .trim()
      .valid("all", "message", "meeting", "channel", "people")
      .required()
      .messages({
        "any.only":
          "Category must be one of: all, message, meeting, channel, people.",
        "any.required": "Category is required.",
      }),
    keyword: Joi.string().trim().required().messages({
      "any.required": "keyword is required.",
    }),
  }).unknown(true),
  /**chat.join.waiting.room */
  "chat.join.waiting.room": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.approve.waiting.room */
  "chat.approve.waiting.room": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.decline.waiting.room */
  "chat.decline.waiting.room": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.attachments */
  "chat.attachments": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.prosody.events */
  "chat.prosody.events": Joi.object({}).unknown(true),
  /**chat.recording.file */
  "chat.recording.file": Joi.object({}).unknown(true),
  /**chat.ai.accept */
  "chat.ai.accept": Joi.object({
    domain: Joi.string().trim().required().messages({
      "any.required": "domain is required.",
    }),
    token: Joi.string().trim().required().messages({
      "any.required": "token is required.",
    }),
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**nats-ai-decline */
  "chat.ai.decline": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.end.conversation */
  "chat.end.conversation": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
  }).unknown(true),
  /**chat.bot.request */
  "chat.bot.request": Joi.object({
    chatId: Joi.string().trim().required().messages({
      "any.required": "chatId is required.",
    }),
    companyUuid: Joi.string().trim().required().messages({
      "any.required": "companyUuid is required.",
    }),
    agentId: Joi.string().trim().required().messages({
      "any.required": "agentId is required.",
    }),
    integrationId: Joi.string().trim().required().messages({
      "any.required": "integrationId is required.",
    }),
    token: Joi.string().trim().required().messages({
      "any.required": "token is required.",
    }),
    users: Joi.array()
      .items(Joi.string().trim().required())
      .required()
      .messages({
        "any.required": "users is required.",
        "array.base": "users must be an array.",
      }),
  }).unknown(true),
  /**chat.bot.request.list */
  "chat.bot.request.list": Joi.object({
    userID: Joi.string().trim().required().messages({
      "any.required": "userID is required.",
    }),
  }).unknown(true),
  /**chat.transcribe.detail */
  "chat.transcribe.detail": Joi.object({
    type: Joi.string().trim().required().messages({
      "any.required": "type is required.",
    }),
    text: Joi.object()
      .pattern(Joi.string().trim(), Joi.string().allow(""))
      .min(1)
      .required()
      .messages({
        "any.required": "text is required.",
        "object.base": "text must be an object.",
      }),
    jid: Joi.string().trim().required().messages({
      "any.required": "jid is required.",
    }),
    room: Joi.string().trim().required().messages({
      "any.required": "room is required.",
    }),
    message_id: Joi.string().trim().required().messages({
      "any.required": "message_id is required.",
    }),
  }).unknown(true),
  /**chat.task.update */
  "chat.task.update": Joi.object({
    taskId: Joi.string().trim().required().messages({
      "any.required": "taskId is required.",
    }),
  }).unknown(true),
  /**chat.task.update */
  "chat.event.update": Joi.object({
    meetingId: Joi.string().trim().required().messages({
      "any.required": "meetingId is required.",
    }),
  }).unknown(true),
  /**chat.meeting.participant.user.insert */
  "chat.meeting.participant.user.insert": Joi.object({
    jid: Joi.string().trim().required().messages({
      "any.required": "jid is required.",
    }),
    meetingId: Joi.string().trim().required().messages({
      "any.required": "meetingId is required.",
    }),
    userUuid: Joi.string().trim().required().messages({
      "any.required": "userUuid is required.",
    }),
  }).unknown(true),
};
