import Joi from "joi";
import { commonValidationList } from "./CommonValidator";

export const saveAccessTokenValidation = Joi.object()
  .options({ abortEarly: false }) // Show all validation errors at once
  .keys({
    type: Joi.string().valid("google", "outlook").required().messages({
      "any.only": "Type must be either 'google' or 'outlook'.",
      "string.empty": "Type is required.",
      "any.required": "Type is required.",
    }),
    token: Joi.string().allow(null, "")
  });

export const meetingListAdmin = commonValidationList.keys({
  company_uuid: Joi.string().uuid().required().messages({
    "string.guid": "Company UUID must be a valid UUID.",
    "string.empty": "Please select company.",
    "any.required": "Please select company.",
  }),
});

