import Joi from "joi";
const validTypes = ["HUBSPOT", "ZOHO", "PIPEDRIVE", "MS_TEAMS", "SALESFORCE", "MONDAY", "ZENDESK", "MICROSOFT"];



export const getTokenValidation = Joi.object()
  .options({ abortEarly: false })
  .keys({
    type: Joi.string().allow("", null).optional(),
    code: Joi.string().required().messages({
      "string.empty": "Authorization code is required",
      "any.required": "Authorization code is required",
    }),
  })
  .unknown(true);
export const onlyTypeValidation = Joi.object()
  .options({ abortEarly: false })
  .keys({
    type: Joi.string()
      .uppercase()
      .valid(...validTypes)   // ⬅ enforce allowed types
      .required()
      .messages({
        "string.empty": "Type is required",
        "any.only": `Type must be one of ${validTypes.join(", ")}`,
        "any.required": "Type is required",
      })
  });

export const callLogValidation = Joi.object()
  .options({ abortEarly: false })
  .keys({
    type: Joi.string()
      .uppercase()
      .valid(...validTypes)   // ⬅ enforce allowed types
      .required()
      .messages({
        "string.empty": "Type is required",
        "any.only": `Type must be one of ${validTypes.join(", ")}`,
        "any.required": "Type is required",
      }),
    limit: Joi.number()
      .integer()
      .min(1)
  })
  .unknown(true);
export const settingsValidation = Joi.object()
  .options({ abortEarly: false })
  .keys({
    type: Joi.string()
      .uppercase()
      .valid(...validTypes)   // ⬅ enforce allowed types
      .required()
      .messages({
        "string.empty": "Type is required",
        "any.only": `Type must be one of ${validTypes.join(", ")}`,
        "any.required": "Type is required",
      }),
    settings: Joi.object().required().messages({
      "object.base": "Settings must be an object",
      "any.required": "Settings are required",
    }),
    id: Joi.string().optional()
  });
