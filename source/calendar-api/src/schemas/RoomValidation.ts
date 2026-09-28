import Joi from "joi";

export const roomValidation = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().allow(null, ""),
    name: Joi.string().allow(null, ""),
    startTime: Joi.string()
      .pattern(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/) // Enforces "Y-m-d H:i:s" format
      .required()
      .messages({
        "string.base": "Start time must be a valid string",
        "string.pattern.base":
          "Start time must be in the format YYYY-MM-DD HH:mm:ss",
        "any.required": "Start time is required",
      }),
    timezone: Joi.string().empty().required().messages({
      "string.base": "Timezone is required",
      "string.empty": "Timezone is required",
      "any.required": "Timezone is required.",
    }),
    duration: Joi.number().allow(null, ""),
    hostName: Joi.string().allow(null, ""),
    allowHost: Joi.string().valid("Y", "N").default("N"),
    meetingType: Joi.string()
      .valid("PRIVATE", "SCHEDULED", "INSTANT")
      .default("SCHEDULED"),
    members: Joi.alternatives().conditional("meetingType", {
      is: "SCHEDULED",
      then: Joi.array()
        .items(
          Joi.object({
            user_uuid: Joi.string().allow(null, ""),
            email: Joi.string().email().required().messages({
              "string.email": "Invalid email format",
              "any.required": "Email is required",
            }),
            name: Joi.string().allow(null, ""),
            type: Joi.string().valid("USER", "AGENT", "GUEST").default("USER"),
          })
        ),
      otherwise: Joi.array()
        .items(
          Joi.object({
            email: Joi.string().email().required(),
            name: Joi.string().required(),
            type: Joi.string().valid("USER", "AGENT", "GUEST").default("USER"),
          })
        )
        .default([]), // Defaults to an empty array if not "SCHEDULED"
    }),
    password: Joi.string().allow(null, "")
  });
export const meetingDetailValidation = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    })
  });

export const meetingEntryValidation = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    meetingId: Joi.string().empty().required().messages({
      "string.base": "Meeting ID is required",
      "string.empty": "Meeting ID is required",
      "any.required": "Meeting ID is required.",
    }),
    token: Joi.string()
      .optional()
      .custom((value, helpers) => {
        if (value !== undefined && value.trim() === '') {
          return helpers.error('any.invalid');
        }
        return value;
      })
      .messages({
        "string.empty": "Provided token cannot be empty",
        'any.invalid': 'Provided token cannot be empty.',
      }),
    password: Joi.string().allow(null, ""),
    userDetail: Joi.object().allow(null, ""),
    name: Joi.string().allow(null, ""),
    email: Joi.string().allow(null, ""),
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
          email: Joi.string().email().required().messages({
            "string.email": "Invalid email format",
            "any.required": "Email is required",
          }),
          name: Joi.string().allow(null, ""),
          type: Joi.string().valid("USER", "AGENT", "GUEST").default("USER"),
        })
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
    })
  });
