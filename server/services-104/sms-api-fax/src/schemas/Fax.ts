import Joi from "joi";

/* default-api adds its own fields to the body it forwards (the rate, what it
   charged, who the receiver is), so unknown keys are allowed throughout. */

export const faxSendValidation = Joi.object().unknown(true).keys({
    from: Joi.string().trim().required().messages({ "any.required": "From is required", "string.empty": "From is required" }),
    to: Joi.string().trim().required().messages({ "any.required": "To is required", "string.empty": "To is required" }),
    mediaUrl: Joi.string().trim().max(2048).required().messages({
        "any.required": "A fax document is required",
        "string.empty": "A fax document is required",
    }),
    pageCount: Joi.number().integer().min(1).max(1000).required().messages({
        "any.required": "Page count is required",
        "number.base": "Page count must be a whole number",
        "number.min": "Page count must be at least 1",
        "number.max": "A fax cannot be more than 1000 pages",
    }),
    telnyx_details: Joi.object().unknown(true).keys({
        telnyx_api_key: Joi.string().required(),
        telnyx_fax_connection_id: Joi.string().required(),
    }).required().messages({ "any.required": "Fax is not configured for this account." }),
});

export const faxToNumberListValidation = Joi.object().unknown(true).keys({
    fromVirtualNumber: Joi.string().trim().required().messages({
        "any.required": "A fax number is required",
        "string.empty": "A fax number is required",
    }),
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(100).optional(),
});

export const faxListValidation = Joi.object().unknown(true).keys({
    filters: Joi.object().unknown(true).keys({
        faxMessageId: Joi.string().trim().pattern(/^\d{5,20}_\d{0,20}$/).required().messages({
            "any.required": "A fax conversation is required",
            "string.empty": "A fax conversation is required",
            "string.pattern.base": "That is not a fax conversation",
        }),
    }).required().messages({ "any.required": "A fax conversation is required" }),
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(100).optional(),
});
