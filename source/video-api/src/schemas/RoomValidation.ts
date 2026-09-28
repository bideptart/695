import Joi from "joi";

const cancelStatusSchema = Joi.string()
  .trim()
  .valid("CANCELED", "CANCEL", "CANCELLED")
  .insensitive();

// export const roomValidation = Joi.object()
//   .options({ abortEarly: false }) // Show all validation errors at once
//   .keys({
//     meetingId: Joi.string().allow(null, ""),
//     name: Joi.string().allow(null, ""),
//     startTime: Joi.string()
//       .pattern(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/) // Enforces "Y-m-d H:i:s" format
//       .required()
//       .messages({
//         "string.base": "Start time must be a valid string",
//         "string.pattern.base":
//           "Start time must be in the format YYYY-MM-DD HH:mm:ss",
//         "any.required": "Start time is required",
//       }),
//     timezone: Joi.string().empty().required().messages({
//       "string.base": "Timezone is required",
//       "string.empty": "Timezone is required",
//       "any.required": "Timezone is required.",
//     }),
//     duration: Joi.number().allow(null, ""),
//     hostName: Joi.string().allow(null, ""),
//     googleCalendarId: Joi.string().allow(null, ""),
//     googleEventId: Joi.string().allow(null, ""),
//     outlookCalendarId: Joi.string().allow(null, ""),
//     outlookEventId: Joi.string().allow(null, ""),
//     allowHost: Joi.string().valid("Y", "N").default("N"),
//     meetingType: Joi.string()
//       .valid("PRIVATE", "SCHEDULED", "INSTANT")
//       .default("SCHEDULED"),
//     members: Joi.alternatives().conditional("meetingType", {
//       is: "SCHEDULED",
//       then: Joi.array()
//         .items(
//           Joi.object({
//             user_uuid: Joi.string().allow(null, ""),
//             email: Joi.string().email().required().messages({
//               "string.email": "Invalid email format",
//               "any.required": "Email is required",
//             }),
//             name: Joi.string().allow(null, ""),
//             type: Joi.string().valid("USER", "AGENT", "GUEST").default("USER"),
//           })
//         ),
//       otherwise: Joi.array()
//         .items(
//           Joi.object({
//             email: Joi.string().email().required(),
//             name: Joi.string().required(),
//             type: Joi.string().valid("USER", "AGENT", "GUEST").default("USER"),
//           })
//         )
//         .default([]), // Defaults to an empty array if not "SCHEDULED"
//     }),
//     password: Joi.string().allow(null, ""),
//     origin: Joi.string().allow(null, ""),
//   });
// export const meetingDetailValidation = Joi.object()
//   .options({ abortEarly: false }) // Show all validation errors at once
//   .keys({
//     meetingId: Joi.string().empty().required().messages({
//       "string.base": "Meeting ID is required",
//       "string.empty": "Meeting ID is required",
//       "any.required": "Meeting ID is required.",
//     })
//   });

export const updateUserDataValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true })
  .keys({
    domain: Joi.string().trim().empty().required().messages({
      "string.base": "domain must be a string",
      "string.empty": "domain is required",
      "any.required": "domain is required",
    }),
    userID: Joi.string().trim().empty().required().messages({
      "string.base": "userID must be a string",
      "string.empty": "userID is required",
      "any.required": "userID is required",
    }),
    name: Joi.string().trim().empty().required().messages({
      "string.base": "name must be a string",
      "string.empty": "name is required",
      "any.required": "name is required",
    }),
    email: Joi.string()
      .trim()
      .empty()
      .email({ tlds: { allow: false } })
      .required()
      .messages({
        "string.base": "email must be a string",
        "string.empty": "email is required",
        "string.email": "email must be a valid email",
        "any.required": "email is required",
      }),
    extension: Joi.string().trim().empty().required().messages({
      "string.base": "extension must be a string",
      "string.empty": "extension is required",
      "any.required": "extension is required",
    }),
  });

export const roomValidation = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    eventTaskId: Joi.string().allow(null, ""),
    meetingId: Joi.string().allow(null, ""),
    name: Joi.string().allow(null, ""),
    status: Joi.string().optional().allow(null, ""),
    startTime: Joi.string()
      .pattern(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/) // Enforces "Y-m-d H:i:s" format
      .when("status", {
        is: cancelStatusSchema,
        then: Joi.optional().allow(null, ""),
        otherwise: Joi.required(),
      })
      .messages({
        "string.base": "Start time must be a valid string",
        "string.pattern.base":
          "Start time must be in the format YYYY-MM-DD HH:mm:ss",
        "any.required": "Start time is required",
      }),
    timezone: Joi.string()
      .empty()
      .when("status", {
        is: cancelStatusSchema,
        then: Joi.optional().allow(null, ""),
        otherwise: Joi.required(),
      })
      .messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required.",
      }),
    duration: Joi.number().allow(null, ""),
    hostName: Joi.string().allow(null, ""),
    googleCalendarId: Joi.string().allow(null, ""),
    googleEventId: Joi.string().allow(null, ""),
    outlookCalendarId: Joi.string().allow(null, ""),
    outlookEventId: Joi.string().allow(null, ""),
    hubspotEventId: Joi.string().allow(null, ""),
    zohoEventId: Joi.string().allow(null, ""),
    description: Joi.string().allow(null, ""),
    contactId: Joi.string().allow(null, ""),
    category: Joi.string().valid("EVENT", "TASK"),
    source: Joi.string()
      .valid(
        "CONTACT",
        "LEAD",
        "DIALER",
        "DEPARTMENT",
        "QUEUE",
        "CALENDAR",
        "APPOINTMENT",
        "CALLBACK",
      )
      .allow(null, ""),
    details: Joi.object().min(0).unknown(true).allow(null, ""),

    // reminder required only if category is TASK
    reminder: Joi.boolean().allow(null, "").default(false).when("category", {
      is: "TASK",
      then: Joi.required(),
    }),

    reminderMode: Joi.array()
      .items(Joi.string().valid("EMAIL", "NOTIFICATION", "SMS"))
      .when("category", {
        is: "TASK",
        then: Joi.required(),
        otherwise: Joi.optional(),
      })
      .messages({
        "any.only":
          "Each reminderMode must be one of [EMAIL, NOTIFICATION, SMS]",
        "any.required": "reminderMode is required when category is TASK",
        "array.base": "reminderMode must be an array",
      }),

    // mode required only if category is TASK
    mode: Joi.string()
      .valid("CHAT", "CALL", "CALENDAR", "VIDEO", "CAMPAIGN")
      .default("SCHEDULED"),

    allowHost: Joi.string().valid("Y", "N").default("N"),

    meetingType: Joi.string()
      .valid("PRIVATE", "SCHEDULED", "INSTANT")
      .default("SCHEDULED"),

    members: Joi.alternatives().conditional("meetingType", {
      is: "SCHEDULED",
      then: Joi.array().items(
        Joi.object({
          user_uuid: Joi.string().allow(null, ""),
          email: Joi.string().email().required().messages({
            "string.email": "Invalid email format",
            "any.required": "Email is required",
          }),
          name: Joi.string().allow(null, ""),
          invitation_sent: Joi.boolean().allow(null, "").default(true),
          type: Joi.string().valid("USER", "AGENT", "GUEST").default("USER"),
        }).unknown(true),
      ),
      otherwise: Joi.array()
        .items(
          Joi.object({
            email: Joi.string().email().required(),
            name: Joi.string().required(),
            type: Joi.string().valid("USER", "AGENT", "GUEST").default("USER"),
          }).unknown(true),
        )
        .default([]), // Defaults to an empty array if not "SCHEDULED"
    }),

    password: Joi.string().allow(null, ""),
    origin: Joi.string().allow(null, ""),
  });

export const meetingEntryValidation = Joi.object()
  .options({ abortEarly: false, allowUnknown: true }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
    token: Joi.string()
      .optional()
      .custom((value, helpers) => {
        if (value !== undefined && value.trim() === "") {
          return helpers.error("any.invalid");
        }
        return value;
      })
      .messages({
        "string.empty": "Provided token cannot be empty",
        "any.invalid": "Provided token cannot be empty.",
      }),
    password: Joi.string().allow(null, ""),
    userDetail: Joi.object().allow(null, ""),
    name: Joi.string().allow(null, ""),
    email: Joi.string().allow(null, ""),
    // sessionId: Joi.string().empty().required().messages({
    //   "string.base": "sessionId ID is required",
    //   "string.empty": "sessionId ID is required",
    //   "any.required": "sessionId ID is required.",
    // }),
    // confirm: Joi.boolean().required().messages({
    //   "boolean.base": "confirm must be a boolean value",
    //   "any.required": "confirm  is required",
    // }),
  });

export const meetingPasswordValidation = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
    password: Joi.string().empty().required().messages({
      "string.base": "Password is required",
      "string.empty": "Password is required",
      "any.required": "Password is required.",
    }),
  });

export const sendMeetingInvites = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
    members: Joi.array()
      .items(
        Joi.object({
          user_uuid: Joi.string().allow(null, ""),
          extension: Joi.string().optional().allow(null, ""),
          sessionId: Joi.string().optional().allow(null, ""),
          email: Joi.string().email().required().messages({
            "string.email": "Invalid email format",
            "any.required": "Email is required",
          }),
          name: Joi.string().allow(null, ""),
          hash: Joi.string().allow(null, ""),
          meetJoined: Joi.boolean().allow(null, "").default(false),
          invitation_sent: Joi.boolean().allow(null, "").default(true),
          type: Joi.string()
            .valid("USER", "AGENT", "GUEST", "ADMIN")
            .default("USER"),
        }).unknown(true),
      )
      .min(1)
      .required()
      .messages({
        "array.base": "Members must be an array",
        "array.min": "At least one member is required",
        "any.required": "Members field is required",
      }),
  });

export const endOngoingMeeting = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
  });

export const hashDecodeUserInfoValidation = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    hash: Joi.string().empty().required().messages({
      "string.base": "Hash is required",
      "string.empty": "Hash is required",
      "any.required": "Hash is required.",
    }),
  });

export const saveAccessToken = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    type: Joi.string().valid("google", "outlook").required().messages({
      "any.only": "Type must be either 'google' or 'outlook'.",
      "string.empty": "Type is required.",
      "any.required": "Type is required.",
    }),
    token: Joi.string().allow(null, ""),
    origin: Joi.string().allow(null, ""),
  });

export const recordMeeting = Joi.object()
  .options({ abortEarly: false })
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
    recordingStartTime: Joi.string().trim().empty(""),
    recordingEndTime: Joi.string().trim().empty(""),
  })
  .or("recordingStartTime", "recordingEndTime")
  .messages({
    "object.missing":
      "Either recordingStartTime or recordingEndTime is required.",
  });

export const meetingFeedbackSaveValidation = Joi.object()
  .options({ abortEarly: false })
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
    name: Joi.string().empty().required().messages({
      "string.base": "Name is required.",
      "string.empty": "Name is required.",
      "any.required": "Name is required.",
    }),
    email: Joi.string().email().required().messages({
      "string.email": "Invalid email format",
      "any.required": "Email is required",
    }),

    rating: Joi.number().min(1).max(5).precision(1).required().messages({
      "any.required": "Rating is required",
      "number.base": "Rating must be a number between 1 and 5",
      "number.min": "Rating must be at least 1",
      "number.max": "Rating cannot exceed 5",
    }),
    feedback: Joi.string().allow(null, ""),
  });

export const meetingSharedVideoValidation = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
    videoRecordingId: Joi.string().empty().required().messages({
      "string.base": "Recording ID is required",
      "string.empty": "Recording ID is required",
      "any.required": "Recording ID is required.",
    }),
    recevierId: Joi.array().required().messages({
      "array.base": "Members must be an array",
      "array.min": "At least one member is required",
      "any.required": "Members field is required",
    }),
    senderUserDetail: Joi.object({
      firstName: Joi.string().empty().required().messages({
        "string.base": "Firstname is required",
        "string.empty": "Firstname is required",
        "any.required": "Firstname is required.",
      }),
      lastName: Joi.string().empty().required().messages({
        "string.base": "Lasttname is required",
        "string.empty": "Lasttname is required",
        "any.required": "Lasttname is required.",
      }),
      userId: Joi.string().empty().required().messages({
        "string.base": "UserId is required",
        "string.empty": "UserId is required",
        "any.required": "UserId is required.",
      }),
      extension: Joi.string().empty().required().messages({
        "string.base": "Extension is required",
        "string.empty": "Extension is required",
        "any.required": "Extension is required.",
      }),
      email: Joi.string().email().required().messages({
        "string.email": "Invalid email format",
        "any.required": "Email is required",
      }),
    })
      .required()
      .messages({
        "object.base": "User Detail must be an object",
        "any.required": "User Detail field is required",
      }),
  });

export const leaveMeetingValidator = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
    sessionId: Joi.string().empty().required().messages({
      "string.base": "sessionId ID is required",
      "string.empty": "sessionId ID is required",
      "any.required": "sessionId ID is required.",
    }),
    type: Joi.string().empty().required().messages({
      "string.base": "type is required",
      "string.empty": "type is required",
      "any.required": "type is required.",
    }),
  });
