"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.userStatus = exports.updateUserSettingValidation = exports.changePasswordValidation = exports.verifyPasswordValidation = exports.forgotPasswordValidation = exports.verifyOtpValidation = exports.sendOtpSignupValidation = exports.sendOtpValidation = exports.logoutValidation = exports.aiBotLoginValidation = exports.guestLoginValidation = exports.loginValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.loginValidation = joi_1.default.object({
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    password: joi_1.default.string().min(6).required().messages({
        "string.min": "password must be at least 6 characters long",
        "any.required": "password is required",
    }),
    version: joi_1.default.string().optional().messages({
        "string.base": "device_id should be of type string",
    }),
    device_token: joi_1.default.string().optional().messages({
        "string.base": "device_token should be of type string",
    }),
    device_type: joi_1.default.string().valid("A", "I", "W", "D").required().messages({
        "any.required": "device_type is required",
        "any.only": "device_type must be one of: online, holiday, away, busy or dnd",
        "string.base": "device_type must be a string",
    }),
    device_id: joi_1.default.string().optional().messages({
        "string.base": "device_id should be of type string",
        "any.required": "device_id is required",
    }),
    device_token_voip: joi_1.default.string().optional().messages({
        "string.base": "device_token_voip should be of type string",
    }),
    captchaToken: joi_1.default.string().trim().allow("", null).optional(),
});
exports.guestLoginValidation = joi_1.default.object({
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    name: joi_1.default.string().required().trim(true).messages({
        "string.base": "Name should be of type string",
        "string.empty": "Name can not be empty",
        "any.required": "Name is required",
    }),
    meetingId: joi_1.default.string().required().trim(true).messages({
        "string.base": "Meeting Id should be of type string",
        "string.empty": "Meeting Id can not be empty",
        "any.required": "Meeting Id is required",
    }),
});
exports.aiBotLoginValidation = joi_1.default.object({
    company_uuid: joi_1.default.string().required().trim(true).messages({
        "string.base": "company_uuid should be of type string",
        "string.empty": "company_uuid can not be empty",
        "any.required": "company_uuid is required",
    }),
    token: joi_1.default.string().required().trim(true).messages({
        "string.base": "token should be of type string",
        "string.empty": "token can not be empty",
        "any.required": "token is required",
    }),
    sessionId: joi_1.default.string().required().trim(true).messages({
        "string.base": "sessionId should be of type string",
        "string.empty": "sessionId can not be empty",
        "any.required": "sessionId is required",
    }),
});
exports.logoutValidation = joi_1.default.object({
    type: joi_1.default.string().valid("single", "all", "except_himself").required().messages({
        "any.required": "type is required",
        "any.only": "type must be one of: single, all or except_himself",
        "string.base": "type must be a string",
    }),
    user_uuid: joi_1.default.string().required().messages({
        "string.base": "user_uuid should be of type string",
        "string.empty": "user_uuid can not be empty",
        "any.required": "user_uuid is required",
    }),
    device_securities: joi_1.default.array()
        .items(joi_1.default.string())
        .when("type", {
        is: joi_1.default.valid("all", "except_himself"),
        then: joi_1.default.array().optional(),
        otherwise: joi_1.default.array().min(1).required(),
    })
        .messages({
        "array.base": "device_securities should be a type of array",
        "array.empty": "device_securities is required",
        "array.min": "device_securities must contain at least one value",
        "any.required": "device_securities is required",
    }),
});
exports.sendOtpValidation = joi_1.default.object({
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    device_id: joi_1.default.string().required().messages({
        "string.base": "device_id should be of type string",
        "string.empty": "device_id can not be empty",
        "any.required": "device_id is required",
    }),
    /* Set by the "remember this device" tick on the login screen. Optional, so
       older frontend builds that never send it keep working and simply always
       get an OTP. Read by the trusted-device check in sendOtp. */
    remember_device: joi_1.default.boolean().optional(),
    /* MCM_TRUST_SECRET_V1: the secret this browser was handed the last time it
       completed a code here. Optional - a browser that has never been trusted,
       or an older build, simply does not send one and gets a code. Joi rejects
       unknown keys on this schema, so without this line the new field would
       come back as "device_token is not allowed" and sign-in would break. */
    device_token: joi_1.default.string().max(200).allow(null, "").optional(),
});
exports.sendOtpSignupValidation = joi_1.default.object({
    captchaToken: joi_1.default.string().allow(null, "").optional(), // captcha-field-otp
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    name: joi_1.default.string().trim(true).allow(null, "").optional().messages({
        "string.base": "Name should be of type string",
    }),
    device_id: joi_1.default.string().required().messages({
        "string.base": "device_id should be of type string",
        "string.empty": "device_id can not be empty",
        "any.required": "device_id is required",
    }),
    website_uuid: joi_1.default.string().required().messages({
        "string.base": "website_uuid should be of type string",
        "string.empty": "website_uuid can not be empty",
        "any.required": "website_uuid is required",
    }),
});
exports.verifyOtpValidation = joi_1.default.object({
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    otp: joi_1.default.string().required().messages({
        "string.base": "otp should be of type string",
        "string.empty": "otp can not be empty",
        "any.required": "otp is required",
    }),
    device_id: joi_1.default.string().required().messages({
        "string.base": "device_id should be of type string",
        "string.empty": "device_id can not be empty",
        "any.required": "device_id is required",
    }),
    /* MCM_TRUST_SECRET_V1: the "skip the code on this device" tick, read at
       verify time because that is when a trust is actually earned. */
    remember_device: joi_1.default.boolean().optional(),
    version: joi_1.default.string().trim().allow(null, "").optional().messages({
        "string.base": "version should be of type string",
    }),
});
exports.forgotPasswordValidation = joi_1.default.object({
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    captchaToken: joi_1.default.string().trim().allow("", null).optional(),
});
exports.verifyPasswordValidation = joi_1.default.object({
    token: joi_1.default.string().required().messages({
        "string.base": "token should be of type string",
        "string.empty": "token can not be empty",
        "any.required": "token is required",
    }),
    password: joi_1.default.string().min(8).required().messages({
        "string.base": "password should be of type string",
        "string.empty": "password can not be empty",
        "string.min": "password must be at least 8 characters long",
        "any.required": "password is required",
    }),
});
exports.changePasswordValidation = joi_1.default.object({
    old_password: joi_1.default.string().required().messages({
        "any.required": "Old password is required",
    }),
    new_password: joi_1.default.string().min(8).required().messages({
        "string.min": "New password must be at least 8 characters long",
        "any.required": "New password is required",
    }),
    confirm_password: joi_1.default.string()
        .valid(joi_1.default.ref("new_password"))
        .required()
        .messages({
        "any.only": "Confirm password must match new password",
        "any.required": "Confirm password is required",
    }),
});
exports.updateUserSettingValidation = joi_1.default.object({
    key: joi_1.default.string()
        .valid("settings", "notification_settings", "greetings", "call_forwarding")
        .required()
        .messages({
        "any.required": "Key is required",
        "any.only": "Key must be one of: settings, notification_settings, greetings or call_forwarding",
        "string.base": "Key must be a string",
    }),
    value: joi_1.default.alternatives().try(joi_1.default.string().required(), joi_1.default.object().required()),
});
exports.userStatus = joi_1.default.object({
    socket_status: joi_1.default.string()
        .valid("online", "holiday", "away", "busy", "dnd")
        .required()
        .messages({
        "any.required": "socket_status is required",
        "any.only": "socket_status must be one of: online, holiday, away, busy or dnd",
        "string.base": "socket_status must be a string",
    }),
});
