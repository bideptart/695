"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.assignBulkRoleByRoleId = exports.assignDidToUserValidator = exports.updateCallerId = exports.rateV2Validation = exports.rateDetailValidation = exports.updateLowBalanceSettings = exports.velidateNotificationSettings = exports.validateUser = exports.registerUser = exports.createUserValidator = exports.createUserValidatorAdmin = exports.loginUser = exports.signupCompanyAdmin = exports.signupUser = void 0;
const joi_1 = __importDefault(require("joi"));
exports.signupUser = joi_1.default.object({
    plan_uuid: joi_1.default.string().required(),
    licenses: joi_1.default.number().required(),
    plan_duration: joi_1.default.number().valid(1, 12).required(),
    /* The get-started flow's human-check token; verified by signupCaptchaGuard
       before the body reaches here, so the schema only has to let it through. */
    captchaToken: joi_1.default.string().allow("", null).optional(),
    first_name: joi_1.default.string().required().min(3).max(20),
    last_name: joi_1.default.string().required().min(1).max(20),
    phone: joi_1.default.string().required().max(15),
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    company_name: joi_1.default.string().required().max(60),
    company_address: joi_1.default.string().required().max(100),
    company_suite: joi_1.default.string(),
    company_city: joi_1.default.string().required().max(35),
    company_state: joi_1.default.string().required().max(35),
    company_country: joi_1.default.string().required().max(35),
    company_postal_code: joi_1.default.string().required().max(35),
    timezone: joi_1.default.string().trim().max(100).allow(null, "").optional(),
    tax_calculation_id: joi_1.default.string().required().max(35),
    is_trial: joi_1.default.string().required(),
    is_direct: joi_1.default.string().optional(),
    device_id: joi_1.default.string().trim().allow(null, "").optional(),
    otp: joi_1.default.string().trim().allow(null, "").optional(),
    website_uuid: joi_1.default.string().trim().allow(null, "").optional(),
    payment: joi_1.default.object().allow(null, ""),
});
exports.signupCompanyAdmin = joi_1.default.object({
    plan_uuid: joi_1.default.string().required(),
    licenses: joi_1.default.number().required(),
    plan_duration: joi_1.default.number().valid(1, 12).required(),
    /* The get-started flow's human-check token; verified by signupCaptchaGuard
       before the body reaches here, so the schema only has to let it through. */
    captchaToken: joi_1.default.string().allow("", null).optional(),
    first_name: joi_1.default.string().required().min(3).max(20),
    last_name: joi_1.default.string().required().min(1).max(20),
    phone: joi_1.default.string().required().max(15),
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    company_name: joi_1.default.string().required().max(60),
    company_address: joi_1.default.string().required().max(100),
    company_suite: joi_1.default.string(),
    company_city: joi_1.default.string().required().max(35),
    company_state: joi_1.default.string().required().max(35),
    company_country: joi_1.default.string().required().max(35),
    company_postal_code: joi_1.default.string().required().max(35),
    timezone: joi_1.default.string().trim().max(100).allow(null, "").optional(),
    is_trial: joi_1.default.string().required(),
    is_direct: joi_1.default.string().required().insensitive().valid('Y', 'N'),
    tax_calculation_id: joi_1.default.alternatives().conditional('is_direct', {
        is: joi_1.default.string().valid('N', 'n'),
        then: joi_1.default.string().required().max(35),
        otherwise: joi_1.default.string().allow(null, "").optional().max(35),
    }),
    payment: joi_1.default.object().allow(null, ""),
});
exports.loginUser = joi_1.default.object({
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    password: joi_1.default.string().required(),
    phone: joi_1.default.string(),
}).xor("email", "phone");
exports.createUserValidatorAdmin = joi_1.default.object({
    /* One letter is a name. The three-character floor turned away Li, Ng, Xu,
       Bo and Oz, and nothing downstream needs the length. */
    first_name: joi_1.default.string().required().min(1).max(20),
    last_name: joi_1.default.string().required().min(1).max(20),
    /* Optional: the platform gives a person their work number, so demanding a
       personal one before anybody can be invited only made admins invent one.
       An empty string is accepted and stored as nothing. */
    phone: joi_1.default.string().allow(null, "").max(15),
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    extension: joi_1.default.number().required().min(1000).max(9999),
    role: joi_1.default.string().required(),
    role_uuid: joi_1.default.string().allow(null, ""),
    custom_role_uuid: joi_1.default.string().allow(null, ""),
    site_uuid: joi_1.default.string().allow(null, ""),
    country: joi_1.default.string().allow(null, ""),
    did: joi_1.default.string().allow(null, ""),
    /* Optional since the platform admin's add-member sends an invite link
       (controllers/Admin/UserController.ts): no password means the person
       chooses their own through the link. A typed one still works as before. */
    password: joi_1.default.string().min(6).max(30).allow(null, ""),
});
exports.createUserValidator = joi_1.default.object({
    /* See createUserValidatorAdmin: a name may be one letter, and a personal
       phone number is not a condition of having an account. */
    first_name: joi_1.default.string().required().min(1).max(20),
    last_name: joi_1.default.string().required().min(1).max(20),
    phone: joi_1.default.string().allow(null, "").max(15),
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    extension: joi_1.default.number().required().min(1000).max(9999),
    role: joi_1.default.string().required(),
    role_uuid: joi_1.default.string().allow(null, ""),
    custom_role_uuid: joi_1.default.string().allow(null, ""),
    site_uuid: joi_1.default.string().allow(null, ""),
    password: joi_1.default.string().required().min(6).max(30),
});
exports.registerUser = joi_1.default.object({
    name: joi_1.default.string().required(),
    email: joi_1.default.string().email().empty().required().max(60).trim(true).messages({
        "string.base": "Email should be a type of text.",
        "string.email": "Please enter valid email address.",
        "string.empty": "Email cannot be an empty field.",
        "any.required": "Email is a required field.",
    }),
    phone: joi_1.default.string().required(),
    country: joi_1.default.string().required(),
});
exports.validateUser = joi_1.default.object({
    type: joi_1.default.string()
        .valid('extension', 'phone', 'email')
        .required()
        .messages({
        'any.required': 'Type is required',
        'any.only': 'Type must be one of: extension, phone, or email',
        'string.base': 'Type must be a string'
    }),
    value: joi_1.default.alternatives()
        .conditional('type', [
        {
            is: 'email',
            then: joi_1.default.string()
                .email()
                .required()
                .messages({
                'any.required': 'Email is required when type is email',
                'string.email': 'Value must be a valid email address',
                'string.empty': 'Email cannot be empty',
                'string.base': 'Email must be a string'
            }),
        },
        {
            is: joi_1.default.valid('phone', 'extension'),
            then: joi_1.default.string()
                .required()
                .messages({
                'any.required': 'Phone or extension value is required',
                'string.empty': 'Phone or extension cannot be empty',
                'string.base': 'Phone or extension must be a string'
            }),
        },
    ])
});
exports.velidateNotificationSettings = joi_1.default.object({
    voicemail: joi_1.default.object(),
    missed: joi_1.default.object(),
    sms: joi_1.default.object(),
    forgot_password: joi_1.default.object()
});
exports.updateLowBalanceSettings = joi_1.default.object({
    enabled: joi_1.default.boolean().required().messages({
        "boolean.base": "Enabled must be a boolean value",
        "any.required": "Enabled is required",
    }),
    on_amount: joi_1.default.string()
        .trim()
        .pattern(/^\d+(\.\d{1,2})?$/)
        .required()
        .messages({
        "string.base": "On amount must be a string",
        "string.empty": "On amount can not be empty",
        "string.pattern.base": "On amount must be a valid amount",
        "any.required": "On amount is required",
    }),
}).unknown(false);
exports.rateDetailValidation = joi_1.default.object({
    dialprefix: joi_1.default.string().required().messages({
        "string.base": "dialprefix should be of type string",
        "string.empty": "dialprefix can not be empty",
        "any.required": "dialprefix is required",
    })
});
exports.rateV2Validation = joi_1.default.object({
    filter: joi_1.default.object({
        key: joi_1.default.string()
            .valid("DIALPREFIX", "COUNTRY")
            .required()
            .messages({
            "string.base": "key should be of type string",
            "any.only": "key must be either 'DIALPREFIX' or 'COUNTRY'",
            "any.required": "key is required",
        }),
        value: joi_1.default.string()
            .required()
            .messages({
            "string.base": "value should be of type string",
            "string.empty": "value can not be empty",
            "any.required": "value is required",
        }),
    }).required(),
});
exports.updateCallerId = joi_1.default.object({
    caller_id: joi_1.default.string().required().messages({
        "string.base": "Caller ID should be of type string",
        "string.empty": "Caller ID can not be empty",
        "any.required": "Caller ID is required",
    })
});
exports.assignDidToUserValidator = joi_1.default.object({
    user_uuid: joi_1.default.string().required().messages({
        "string.base": "User UUID should be of type string",
        "string.empty": "User UUID can not be empty",
        "any.required": "User UUID is required",
    }),
    did_number: joi_1.default.string().required().messages({
        "string.base": "DID Number should be of type string",
        "string.empty": "DID Number can not be empty",
        "any.required": "DID Number is required",
    }),
});
exports.assignBulkRoleByRoleId = joi_1.default.object({
    role_uuid: joi_1.default.string().trim().required().messages({
        "string.base": "Role UUID should be a type of text.",
        "string.empty": "Role UUID cannot be an empty field.",
        "any.required": "Role UUID is a required field.",
    }),
    users: joi_1.default.array().items(joi_1.default.string().trim().required().messages({
        "string.base": "User UUID should be a type of text.",
        "string.empty": "User UUID cannot be empty.",
    })).min(1).required().messages({
        "array.base": "Users must be an array.",
        "array.min": "Users must contain at least one user.",
        "any.required": "Users is a required field.",
    }),
});
