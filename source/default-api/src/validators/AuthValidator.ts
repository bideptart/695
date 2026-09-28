import Joi from "joi";

export const loginValidation = Joi.object({
    email: Joi.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    password: Joi.string().min(6).required().messages({
        "string.min": "password must be at least 6 characters long",
        "any.required": "password is required",
    }),

    version: Joi.string().optional().messages({
        "string.base": "device_id should be of type string",
    }),
    device_token: Joi.string().optional().messages({
        "string.base": "device_token should be of type string",
    }),
    device_type: Joi.string().valid("A", "I", "W", "D").required().messages({
        "any.required": "device_type is required",
        "any.only":
            "device_type must be one of: online, holiday, away, busy or dnd",
        "string.base": "device_type must be a string",
    }),
    device_id: Joi.string().optional().messages({
        "string.base": "device_id should be of type string",
        "any.required": "device_id is required",
    }),
    device_token_voip: Joi.string().optional().messages({
        "string.base": "device_token_voip should be of type string",
    }),
    captchaToken: Joi.string().trim().allow("", null).optional(),
});

export const guestLoginValidation = Joi.object({
    email: Joi.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    name: Joi.string().required().trim(true).messages({
        "string.base": "Name should be of type string",
        "string.empty": "Name can not be empty",
        "any.required": "Name is required",
    }),
    meetingId: Joi.string().required().trim(true).messages({
        "string.base": "Meeting Id should be of type string",
        "string.empty": "Meeting Id can not be empty",
        "any.required": "Meeting Id is required",
    }),
});

export const aiBotLoginValidation = Joi.object({
    company_uuid: Joi.string().required().trim(true).messages({
        "string.base": "company_uuid should be of type string",
        "string.empty": "company_uuid can not be empty",
        "any.required": "company_uuid is required",
    }),
    token: Joi.string().required().trim(true).messages({
        "string.base": "token should be of type string",
        "string.empty": "token can not be empty",
        "any.required": "token is required",
    }),
    sessionId: Joi.string().required().trim(true).messages({
        "string.base": "sessionId should be of type string",
        "string.empty": "sessionId can not be empty",
        "any.required": "sessionId is required",
    }),
});

export const logoutValidation = Joi.object({
    type: Joi.string().valid("single", "all", "except_himself").required().messages({
        "any.required": "type is required",
        "any.only": "type must be one of: single, all or except_himself",
        "string.base": "type must be a string",
    }),
    user_uuid: Joi.string().required().messages({
        "string.base": "user_uuid should be of type string",
        "string.empty": "user_uuid can not be empty",
        "any.required": "user_uuid is required",
    }),
    device_securities: Joi.array()
        .items(Joi.string())
        .when("type", {
            is: Joi.valid("all", "except_himself"),
            then: Joi.array().optional(),
            otherwise: Joi.array().min(1).required(),
        })
        .messages({
            "array.base": "device_securities should be a type of array",
            "array.empty": "device_securities is required",
            "array.min": "device_securities must contain at least one value",
            "any.required": "device_securities is required",
        }),
});

export const sendOtpValidation = Joi.object({
    email: Joi.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    device_id: Joi.string().required().messages({
        "string.base": "device_id should be of type string",
        "string.empty": "device_id can not be empty",
        "any.required": "device_id is required",
    }),
    /* Set by the "remember this device" tick on the login screen. Optional, so
       older frontend builds that never send it keep working and simply always
       get an OTP. Read by the trusted-device check in sendOtp. */
    remember_device: Joi.boolean().optional(),
});

export const sendOtpSignupValidation = Joi.object({
    /* The captcha guard verifies this before the schema runs; the schema must not refuse it. */
    captchaToken: Joi.string().allow(null, "").optional(),
    email: Joi.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    name: Joi.string().trim(true).allow(null, "").optional().messages({
        "string.base": "Name should be of type string",
    }),
    device_id: Joi.string().required().messages({
        "string.base": "device_id should be of type string",
        "string.empty": "device_id can not be empty",
        "any.required": "device_id is required",
    }),
    website_uuid: Joi.string().required().messages({
        "string.base": "website_uuid should be of type string",
        "string.empty": "website_uuid can not be empty",
        "any.required": "website_uuid is required",
    }),
});

export const verifyOtpValidation = Joi.object({
    email: Joi.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    otp: Joi.string().required().messages({
        "string.base": "otp should be of type string",
        "string.empty": "otp can not be empty",
        "any.required": "otp is required",
    }),
    device_id: Joi.string().required().messages({
        "string.base": "device_id should be of type string",
        "string.empty": "device_id can not be empty",
        "any.required": "device_id is required",
    }),
    version: Joi.string().trim().allow(null, "").optional().messages({
        "string.base": "version should be of type string",
    }),
});

export const forgotPasswordValidation = Joi.object({
    email: Joi.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    captchaToken: Joi.string().trim().allow("", null).optional(),
});

export const verifyPasswordValidation = Joi.object({
    token: Joi.string().required().messages({
        "string.base": "token should be of type string",
        "string.empty": "token can not be empty",
        "any.required": "token is required",
    }),
    password: Joi.string().min(8).required().messages({
        "string.base": "password should be of type string",
        "string.empty": "password can not be empty",
        "string.min": "password must be at least 8 characters long",
        "any.required": "password is required",
    }),
});

export const changePasswordValidation = Joi.object({
    old_password: Joi.string().required().messages({
        "any.required": "Old password is required",
    }),
    new_password: Joi.string().min(8).required().messages({
        "string.min": "New password must be at least 8 characters long",
        "any.required": "New password is required",
    }),
    confirm_password: Joi.string()
        .valid(Joi.ref("new_password"))
        .required()
        .messages({
            "any.only": "Confirm password must match new password",
            "any.required": "Confirm password is required",
        }),
});

export const updateUserSettingValidation = Joi.object({
    key: Joi.string()
        .valid(
            "settings",
            "notification_settings",
            "greetings",
            "call_forwarding",
        )
        .required()
        .messages({
            "any.required": "Key is required",
            "any.only":
                "Key must be one of: settings, notification_settings, greetings or call_forwarding",
            "string.base": "Key must be a string",
        }),
    value: Joi.alternatives().try(
        Joi.string().required(),
        Joi.object().required(),
    ),
});

export const userStatus = Joi.object({
    socket_status: Joi.string()
        .valid("online", "holiday", "away", "busy", "dnd")
        .required()
        .messages({
            "any.required": "socket_status is required",
            "any.only":
                "socket_status must be one of: online, holiday, away, busy or dnd",
            "string.base": "socket_status must be a string",
        }),
});
