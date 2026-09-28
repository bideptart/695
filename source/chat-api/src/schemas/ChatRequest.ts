import { ChatActivity } from "@/models/request/IChatActivityAttributes";
import Joi from "joi";

export const validateSendInvite = Joi.object()
  .options({ abortEarly: false })
  .keys({
    email: Joi.string().trim().email().required().messages({
      "string.base": "Email is required",
      "string.email": "Email must be a valid email address",
      "string.empty": "Email is required",
      "any.required": "Email is required",
    }),
  });

export const validateUpdateStatusInvite = Joi.object({
  status: Joi.string().valid("ACCEPTED", "REJECTED").required().messages({
    "any.only": "Status must be either ACCEPTED or REJECTED",
    "any.required": "Status is required",
    "string.empty": "Status cannot be empty",
  }),
  inviteId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.base": "Invite ID must be a string",
      "string.empty": "Invite ID cannot be empty",
      "string.pattern.base": "Invite ID is invalid",
      "any.required": "Invite ID is required",
    }),
});

export const validateActivityList = Joi.object({
  type: Joi.string()
    .valid(...Object.values(ChatActivity))
    .required()
    .messages({
      "any.only": `Type must be either ${Object.values(ChatActivity).join(", ")}`,
      "any.required": "Type is required",
      "string.empty": "Type cannot be empty",
    }),
});

export const validateUpdateUserData = Joi.object()
  .options({ abortEarly: false })
  .keys({
    domain: Joi.string().trim().required().messages({
      "string.base": "domain is required",
      "string.empty": "domain is required",
      "any.required": "domain is required.",
    }),
    userID: Joi.string().trim().required().messages({
      "string.base": "userID is required",
      "string.empty": "userID is required",
      "any.required": "userID is required.",
    }),
    name: Joi.string().trim().required().messages({
      "string.base": "name is required",
      "string.empty": "name is required",
      "any.required": "name is required.",
    }),
    email: Joi.string().trim().required().messages({
      "string.base": "email is required",
      "string.empty": "email is required",
      "any.required": "email is required.",
    }),
  })
  .unknown(true);

export const validateCreateChannel = Joi.object()
  .options({ abortEarly: false })
  .keys({
    chatId: Joi.string().trim().required().messages({
      "string.base": "Chat ID is required",
      "string.empty": "Chat ID is required",
      "any.required": "Chat ID is required",
    }),
    name: Joi.string().trim().required().messages({
      "string.base": "Name is required",
      "string.empty": "Name is required",
      "any.required": "Name is required",
    }),
    users: Joi.array()
      .items(
        Joi.object().min(1).messages({
          "object.min": "User object cannot be empty",
        }),
      )
      .min(1)
      .required()
      .messages({
        "array.base": "Users must be an array of objects",
        "array.min": "Users array cannot be empty",
        "any.required": "Users are required",
      }),
    description: Joi.string().allow(""),
    message: Joi.string().allow(""),
    avatar: Joi.string().allow(""),
    privacy_settings: Joi.string()
      .default("private")
      .valid("public", "private", "anyone_can_join")
      .optional()
      .messages({
        "any.only":
          "Privacy settings must be either 'public' or 'private' or 'anyone_can_join'",
        "any.required": "Privacy settings are required",
        "string.empty": "Privacy settings cannot be empty",
      }),
    permissions: Joi.object()
      .pattern(
        Joi.string(),
        Joi.object({
          key: Joi.string()
            .valid("only-admin", "everyone", "custom")
            .required()
            .messages({
              "any.required": "Permission key is required",
              "any.only":
                "Permission key must be 'only-admin', 'everyone', or 'custom'",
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
        "object.base": "Permissions must be an object",
        "any.required": "Permissions are required",
      }),
  });

export const validateUpdateChannel = Joi.object()
  .options({ abortEarly: false })
  .keys({
    chatId: Joi.string().trim().required().messages({
      "string.base": "Chat ID is required",
      "string.empty": "Chat ID is required",
      "any.required": "Chat ID is required",
    }),
    name: Joi.string().trim().required().messages({
      "string.base": "Name is required",
      "string.empty": "Name is required",
      "any.required": "Name is required",
    }),
    description: Joi.string().allow(""),
    message: Joi.string().allow(""),
    privacy_settings: Joi.string()
      .default("private")
      .valid("public", "private", "anyone_can_join")
      .optional()
      .messages({
        "any.only":
          "Privacy settings must be either 'public' or 'private' or 'anyone_can_join'",
        "any.required": "Privacy settings are required",
        "string.empty": "Privacy settings cannot be empty",
      }),
    permissions: Joi.object()
      .pattern(
        Joi.string(),
        Joi.object({
          key: Joi.string()
            .valid("only-admin", "everyone", "custom")
            .required()
            .messages({
              "any.required": "Permission key is required",
              "any.only":
                "Permission key must be 'only-admin', 'everyone', or 'custom'",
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
        "object.base": "Permissions must be an object",
        "any.required": "Permissions are required",
      }),
  });

export const validateDeleteChannel = Joi.object()
  .options({ abortEarly: false })
  .keys({
    chatId: Joi.string().trim().required().messages({
      "string.base": "Chat ID is required",
      "string.empty": "Chat ID is required",
      "any.required": "Chat ID is required",
    }),
  });

export const prosodyEvents = Joi.object()
  .options({ abortEarly: false })
  .keys({})
  .unknown(true);

export const chatGlobalSearch = Joi.object()
  .options({ abortEarly: false })
  .keys({
    category: Joi.string()
      .trim()
      .valid("all", "message", "file", "image", "group", "meeting", "channel")
      .required()
      .messages({
        "string.base": "Category must be a string.",
        "string.empty": "Category is required.",
        "any.only":
          "Category must be one of: all, message, file, image, group, meeting, channel.",
        "any.required": "Category is required.",
      }),
    keyword: Joi.string().trim().required().messages({
      "string.base": "Keyword is required",
      "string.empty": "Keyword is required",
      "any.required": "Keyword is required.",
    }),
  })
  .unknown(true);
