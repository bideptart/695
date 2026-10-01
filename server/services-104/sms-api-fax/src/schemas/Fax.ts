import Joi from "joi";

/* default-api adds its own fields to the body it forwards (the rate, what it
   charged, who the receiver is), so unknown keys are allowed throughout. */

const IDEMPOTENCY_KEY_MESSAGE = "The idempotency key must be 16 to 64 letters, digits, hyphens or underscores";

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
    /* One per composed fax, made by the portal. Leaving it out is allowed and
       means "send, as before"; anything else that is not a key is refused -
       quietly sending without the protection the caller asked for would be
       worse than saying so. */
    idempotency_key: Joi.string().pattern(/^[A-Za-z0-9_-]{16,64}$/).optional().messages({
        "string.base": IDEMPOTENCY_KEY_MESSAGE,
        "string.empty": IDEMPOTENCY_KEY_MESSAGE,
        "string.pattern.base": IDEMPOTENCY_KEY_MESSAGE,
    }),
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
        /* The same words as historyFilter in helpers/fax.ts, which checks
           again: the repository is also called without this schema. */
        direction: Joi.valid("outbound", "inbound").optional().messages({
            "any.only": "Direction must be outbound or inbound",
        }),
        status: Joi.valid("delivered", "received", "failed", "pending").optional().messages({
            "any.only": "Status must be delivered, received, failed or pending",
        }),
    }).required().messages({ "any.required": "A fax conversation is required" }),
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(100).optional(),
    /* Strict: the body is used as it arrived, and "true" in quotes would pass a
       lenient check here and then not be the boolean the repository looks for. */
    peek: Joi.boolean().strict().optional().messages({ "boolean.base": "Peek must be true or false" }),
});
