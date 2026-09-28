import Joi from "joi";

export const guestLogin = Joi.object().options({ abortEarly: false }).keys({
    name: Joi.string().trim().required().messages({
        "string.base": "Name is required",
        "string.empty": "Name is required",
        "any.required": "Name is required",
    }),
    email: Joi.string().trim().email().required().messages({
        "string.base": "Email is required",
        "string.email": "Email must be a valid email address",
        "string.empty": "Email is required",
        "any.required": "Email is required",
    }),
})

export const getUserDetails = Joi.object().options({ abortEarly: false }).keys({
    version: Joi.string().allow(null, ""),
    device_token: Joi.string().allow(null, ""),
    device_type: Joi.string().valid('A', 'I', 'W', 'D').optional().messages({
        "string.base": "Device type should be a string",
        "any.only": "Device type must be A, I, W, D"
    }),
    device_token_voip: Joi.string().allow(null, ""),
    device_id: Joi.string().empty().when('device_type', {
        is: Joi.exist(),
        then: Joi.when('device_type', {
            is: Joi.valid('A', 'I'),
            then: Joi.required().messages({
                "string.base": "Device ID is required when device type is A or I",
                "string.empty": "Device ID cannot be empty when device type is A or I",
                "any.required": "Device ID is required when device type is A or I"
            }),
            otherwise: Joi.optional()
        }),
        otherwise: Joi.optional()
    }),
    source: Joi.string().allow(null, ""),
});

export const authLogout = Joi.object().options({ abortEarly: false }).keys({
    device_type: Joi.string().valid('A', 'I', 'W', 'D').required().messages({
        "string.base": "Device type is required",
        "string.empty": "Device type is required",
        "any.only": "Device type must be A, I, W, D"
    }),
    device_id: Joi.when('device_type', {
        is: Joi.valid('A', 'I'),
        then: Joi.string().required().trim().messages({
            "string.base": "Device ID is required",
            "string.empty": "Device ID is required",
            "any.required": "Device ID is required"
        }),
        otherwise: Joi.string().optional().trim()
    }),
});

export const validateAgencyMemberList = Joi.object().options({ abortEarly: false }).keys({
    email: Joi.string().trim().email().required().messages({
        "string.base": "Email is required",
        "string.email": "Email must be a valid email address",
        "string.empty": "Email is required",
        "any.required": "Email is required",
    }),
    agency_id: Joi.any().required().messages({
        "string.base": "Agency ID is required",
        "string.empty": "Agency ID is required",
        "any.required": "Agency ID is required",
    })
})

export const validateSearchMembers = Joi.object().options({ abortEarly: false }).keys({
    email: Joi.string().allow('', null).optional().messages({
        "string.base": "Email is required",
        "string.empty": "Email is required",
        "any.required": "Email is required",
    })
})

export const validateMemberList = Joi.object().options({ abortEarly: false }).keys({}).unknown(true);

export const validateSearchMembersForDm = Joi.object().options({ abortEarly: false }).keys({
    search: Joi.string().allow('', null).optional()
})

export const validateAgencyFav = Joi.object().options({ abortEarly: false }).keys({
    agencyId: Joi.string().required().messages({
        "string.base": "Agency ID is required",
        "string.empty": "Agency ID is required",
        "any.required": "Agency ID is required"
    }),
    action: Joi.string().valid("ADD", "REMOVE").required().messages({
        "string.base": "action is required",
        "string.empty": "action is required",
        "any.required": "action is required",
        "any.only": "action must be ADD,REMOVE"
    })
})