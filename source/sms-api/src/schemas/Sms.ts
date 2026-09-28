import Joi from "joi";

export const smsValidation = Joi.object().options({ abortEarly: false }).keys({
    from: Joi.string().empty().required().messages({
        "string.base": "From is required",
        "string.empty": "From is required",
        "any.required": "From is required",
    }),
    to: Joi.string().empty().required().messages({
        "string.base": "To is required",
        "string.empty": "To is required",
        "any.required": "To is required",
    }),
    text: Joi.string().empty().required().messages({
        "string.base": "Text is required",
        "string.empty": "Text is required",
        "any.required": "Text is required",
    }),
    direction: Joi.string().allow(null, ""),
    to_tenant_uuid: Joi.string().allow(null, ""),
    to_contact_name: Joi.string().allow(null, ""),
    to_contact_id: Joi.string().allow(null, ""),
    to_user_uuid: Joi.string().allow(null, ""),
    sms_rate: Joi.number().allow(null, ""),
    is_message_free: Joi.boolean().allow(null, ""),
    sms_free: Joi.number().allow(null, ""),
    sms: Joi.number().allow(null, ""),
    sms_used: Joi.number().allow(null, ""),
    message_type: Joi.string().allow(null, ""),
    first_name: Joi.string().allow(null, ""),
    last_name: Joi.string().allow(null, ""),
    user_details: Joi.object().allow(null, ""),
    destination_country: Joi.string().allow(null, ""),
    available_balance: Joi.number().allow(null, ""),
    isMMS: Joi.boolean().allow(null, ""),
    mediaUrl: Joi.string().allow(null, ""),
    filename: Joi.string().allow(null, ""),
});

export const smsVerify = Joi.object().options({ abortEarly: false }).keys({
    messageId: Joi.string().empty().required().messages({
        "string.base": "Message ID is required",
        "string.empty": "Message ID is required",
        "any.required": "Message ID is required",
    }),
});

export const smsValidationOmni = Joi.object().options({ abortEarly: false }).keys({
    from: Joi.string().empty().required().messages({
        "string.base": "From is required",
        "string.empty": "From is required",
        "any.required": "From is required",
    }),
    to: Joi.string().empty().required().messages({
        "string.base": "To is required",
        "string.empty": "To is required",
        "any.required": "To is required",
    }),
    text: Joi.string().empty("").messages({
        "string.base": "Text is required",
        "string.empty": "Text is required",
        "any.required": "Text is required",
    }),
    type: Joi.string().empty().required().valid("whatsapp", "facebook", "instagram", "telegram").trim(true).messages({
        "string.base": "Type is required",
        "string.empty": "Type is required",
        "any.required": "Type is required",
        "any.only": "Type must be one of [whatsapp, facebook, instagram, telegram]",
    }),
    number_app_id: Joi.string().empty().required().messages({
        "string.base": "Number App Id is required",
        "string.empty": "Number App Id is required",
        "any.required": "Number App Id is required",
    }),
    token: Joi.string().empty().required().messages({
        "string.base": "Token  is required",
        "string.empty": "Token is required",
        "any.required": "Token is required",
    }),
    components: Joi.array().allow(null, "").messages({
        "array.base": "Components must be an array",
        "any.required": "Components are required",
    }),
    direction: Joi.string().allow(null, ""),
    template_name: Joi.string().allow(null, ""),
    to_tenant_uuid: Joi.string().allow(null, ""),
    to_user_uuid: Joi.string().allow(null, ""),
    tenant_uuid: Joi.string().allow(null, ""),
    user_uuid: Joi.string().allow(null, ""),
}).or("text", "components").messages({
    "object.missing": "Either text or components is required",
});

export const smsNotificationValidation = Joi.object().options({ abortEarly: false }).keys({
    to: Joi.string().empty().required().messages({
        "string.base": "To is required",
        "string.empty": "To is required",
        "any.required": "To is required",
    }),
    body: Joi.string().empty().required().messages({
        "string.base": "Body is required",
        "string.empty": "Body is required",
        "any.required": "Body is required",
    }),
});

export const deleteSmsHistory = Joi.object().options({ abortEarly: false }).keys({
    chat_ids: Joi.array().empty().required().messages({
        'array.base': 'Chat ID should be a type of array',
        'array.empty': 'Chat ID is required',
        'any.required': 'Chat ID is required',
    }),
});

export const integrateSocialMediaChannelValidation = Joi.object()
    .options({ abortEarly: false }) // Show all validation errors at once
    .keys({
        type: Joi.string().valid("facebook", "instagram", "whatsapp", "telegram").required().messages({
            "any.only": "Type must be either 'facebook', 'instagram', 'whatsapp' or 'telegram'.",
            "string.empty": "Type is required.",
            "any.required": "Type is required.",
        }),
        username: Joi.string().empty().required().messages({
            "string.base": "username is a required field.",
            "string.empty": "username is a required field.",
            "any.required": "username is a required field."
        }),
        token: Joi.string().empty().required().messages({
            "string.base": "token is a required field.",
            "string.empty": "token is a required field.",
            "any.required": "token is a required field."
        }),
    });
