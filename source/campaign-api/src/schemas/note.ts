import Joi from "joi";

const userDetailSchema = Joi.object().unknown(true).optional();

export const notesListValidation = Joi.object({
    page: Joi.number()
        .integer()
        .min(1)
        .optional(),

    limit: Joi.number()
        .integer()
        .min(1)
        .max(200)
        .optional(),

    sort: Joi.object({
        key: Joi.string().required(),
        desc: Joi.boolean().required(),
    }).optional(),

    phone: Joi.string().required(),
    sipCallId: Joi.string().allow(null, ""), // no use in backend for handle front end error.

    search: Joi.string()
        .allow("")
        .optional(),

    filters: Joi.array()
        .items(
            Joi.object({
                key: Joi.string().required(),
                value: Joi.any().required(),
            })
        )
        .optional(),

    filter_date: Joi.object({
        from: Joi.string().optional(),
        to: Joi.string().optional(),
    }).optional(),
    userDetail: userDetailSchema,
});


export const notesDispositionSaveValidation = Joi.object().options({ abortEarly: false }).keys({
    contactId: Joi.string().allow(null, ""),
    queueUuid: Joi.string().allow(null, ""),
    client_uuid: Joi.string().trim().optional().allow(null, ""),
    wrap_up_start: Joi.date().optional().allow(null).messages({
        "date.base": "Wrap-up start must be a valid date.",
    }),
    wrap_up_end: Joi.date().optional().allow(null).messages({
        "date.base": "Wrap-up end must be a valid date.",
    }),
    sipCallId: Joi.string().allow(null, "").optional().messages({
        'any.required': 'sipcallId is required',
        'string.empty': 'sipcallId cannot be empty'
    }),

    contactName: Joi.string().allow(null, ""),
    campaignNumberId: Joi.string().allow(null, ""),

    contactPhone: Joi.string().allow(null, "").optional().messages({
        'any.required': 'Contact Phone is required',
        'string.empty': 'Contact Phone cannot be empty'
    }),
    // contactPhone: Joi.string()
    //     .regex(/^\+?[1-9]\d{1,14}$/)
    //     .required()
    //     .messages({
    //         'string.pattern.base': 'Contact Phone must be a valid phone number (e.g. +1234567890)',
    //         'any.required': 'Contact Phone is required'
    //     }),

    contactEmail: Joi.string().email().lowercase().allow(null, "").messages({
        'string.email': 'Please enter a valid email address'
    }),

    callbackScheduledDate: Joi.date()
        .iso()
        .optional()
        .messages({
            "date.format": "Callback scheduled date must be in ISO format"
        }),

    source: Joi.string().required(),
    wrap_time_sec: Joi.number().allow(null, "").optional(),
    serviceDetail: Joi.object({
        name: Joi.string().allow(null, "").optional(),
        type: Joi.string().allow(null, "").optional(),
        uuid: Joi.string().allow(null, "").optional(),
    })
        .allow(null)
        .optional()
        .messages({
            'any.required': 'ServiceDetail is required',
            'object.base': 'ServiceDetail field must be a valid object'
        }),
    disposition: Joi.object({
        _id: Joi.string().required(),
        disposition: Joi.string().required(),
        name: Joi.string().required(),
        extension: Joi.string().required(),
        uuid: Joi.string().required(),
        createdAt: Joi.date().iso().required()
    }),
    note: Joi.object({
        note: Joi.string().required().messages({
            'string.empty': 'Note text cannot be empty'
        }),
        name: Joi.string().required(),
        extension: Joi.string().required(),
        source: Joi.string().allow(null, "").optional(),
        user_uuid: Joi.string().required(),
        createdAt: Joi.date().iso().required()
            .optional()
            .messages({
                'object.base': 'Disposition must be a valid object'
            }),
    })
        .optional()
        .messages({
            'any.required': 'The note is required',
            'object.base': 'The note field must be a valid object'
        }),
    userDetail: userDetailSchema

}).options({ abortEarly: false });



