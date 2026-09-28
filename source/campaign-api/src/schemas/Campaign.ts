
import Joi from "joi";

const userDetailSchema = Joi.object().unknown(true).optional();
const allowedFields = ['campaignType', 'campaign_uuid', 'disposition_uuid', 'dialMethod', 'campaignStatus', 'totalCall', 'DialedCall', 'PendingCall', 'connected', 'DialedButNotAnswered', 'dnc', 'createdById', 'createdByName'];

const strictFilters = Joi.array().items(
    Joi.object({
        key: Joi.string().valid(...allowedFields).required(),
        value: Joi.alternatives().try(Joi.string(), Joi.number(), Joi.boolean()).required()
    })
);

export const paginationSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(200).default(25),
    search: Joi.string().allow('').trim().optional(),
    dialMethod: Joi.string().allow('').trim().optional(),

    sort: Joi.object({
        key: Joi.string().required(),
        desc: Joi.boolean().required()
    }).optional(),

    // Strict filters validation
    filters: strictFilters,
    filter_date: Joi.object({
        from: Joi.string().required().messages({
            "string.base": "filter_date.from should be a valid date string",
            "any.required": "filter_date.from is required",
        }),
        to: Joi.string().required().messages({
            "string.base": "filter_date.to should be a valid date string",
            "any.required": "filter_date.to is required",
        }),
    }).optional(),
    timezone: Joi.string().optional(),
    userDetail: userDetailSchema
}).unknown(false);

export const campaignListValidation = paginationSchema.append({
    // memberId: Joi.string().allow('').optional()
});

export const campaignGlobalSearchValidation = Joi.object({
    searchText: Joi.string().allow('').trim().optional().default(''),
    limit: Joi.number().integer().min(1).max(200).default(2),
}).unknown(false);


/* ===== Campaign upsert schema starts ===== */

const baseFields = {
    campaignId: Joi.string().optional().messages({
        "string.base": "campaignId should be a type of string",
        "string.empty": "campaignId cannot be an empty field",
        "any.required": "campaignId is required",
    }),
    campaignStatus: Joi.string().valid('NEW', 'PROCESSING', 'PAUSE', 'COMPLETED').optional(),
    campaignType: Joi.string().valid('SMS', 'MMS', 'EMAIL', 'CALL').messages({
        'any.only': 'campaignType must be one of SMS, MMS, EMAIL, CALL',
        'string.empty': 'campaignType cannot be empty',
        'any.required': 'campaignType is required',
    }),
    name: Joi.string().messages({
        'string.base': 'name should be a string',
        'string.empty': 'name cannot be empty',
        'any.required': 'name is required',
    }),
    siteId: Joi.string().messages({
        'string.base': 'siteId should be a string',
        'string.empty': 'siteId cannot be empty',
        'any.required': 'siteId  is required',
    }),
    members: Joi.array().items(
        Joi.object({
            user_uuid: Joi.string().required(),
            first_name: Joi.string().allow(null, "").required(),
            last_name: Joi.string().allow(null, "").required(),
            email: Joi.string().allow(null, "").required(),
            extension: Joi.string().allow(null, "").required(),
            role: Joi.string().allow(null, "").required(),
            domain: Joi.string().allow(null, "").required(),
        }).unknown(true)
    )
        .default([])
        .messages({
            'array.base': 'members must be an array of member objects',
        }),
    normalizeCampaignMembers: Joi.array().items(
        Joi.object({
            user_uuid: Joi.string().required(),
            first_name: Joi.string().allow(null, "").required(),
            last_name: Joi.string().allow(null, "").required(),
            email: Joi.string().allow(null, "").required(),
            extension: Joi.string().allow(null, "").required(),
            role: Joi.string().allow(null, "").required(),
            domain: Joi.string().allow(null, "").required(),
        }).unknown(true)
    )
        .default([])
        .messages({
            'array.base': 'normalizeCampaignMembers must be an array of member objects',
        }),
    agentDisposition: Joi.array().items(
        Joi.object({
            _id: Joi.string().regex(/^[0-9a-fA-F]{24}$/).required(),
            disposition: Joi.object({
                name: Joi.string().required(),
            }).required()
        })
    ),
    script: Joi.string().allow(null, ""),
    queue: Joi.string().allow(null, "").optional(),
    queue_extension: Joi.string().allow(null, "").optional(),
    description: Joi.string().allow(null, ""),
    contactId: Joi.array().items(Joi.string().messages({
        'string.base': 'Each contactId should be a string',
        'string.empty': 'contactId entries cannot be empty',
    })).messages({
        'array.base': 'contactId should be an array of strings',
    }),
    groupId: Joi.array().items(Joi.string().messages({
        'string.base': 'Each groupId should be a string',
        'string.empty': 'groupId entries cannot be empty',
    })).messages({
        'array.base': 'groupId should be an array of strings',
        'any.required': 'groupId is required',
    }),
    callerId: Joi.array().items(Joi.string().messages({
        'string.base': 'Each callerId should be a string',
        'string.empty': 'callerId entries cannot be empty',
    })).messages({
        'array.base': 'callerId should be an array of strings',
        'any.required': 'callerId is required',
    }),
    require_consent: Joi.boolean().allow(null),
    rotateCallerId: Joi.boolean().messages({
        'boolean.base': 'rotateCallerId should be a boolean',
    }),
    allowSkipping: Joi.boolean().messages({
        'boolean.base': 'allowSkipping should be a boolean',
    }),
    agentScripting: Joi.boolean().messages({
        'boolean.base': 'agentScripting should be a boolean',
    }),
    upload_leads: Joi.string().allow(null, ""),
    lead_uuid: Joi.array().allow(null, ""),
    upload_voice: Joi.string().allow(null, ""),
    timezone: Joi.string().messages({
        'string.base': 'timezone should be a string',
        'string.empty': 'timezone cannot be empty',
    }),
    startDate: Joi.date().messages({
        'date.base': 'startDate should be a valid date',
    }),
    endDate: Joi.date().messages({
        'date.base': 'endDate should be a valid date',
    }),
    dialMethod: Joi.string().valid('PREDICTIVE', 'PROGRESSIVE', 'PREVIEW', 'INBOUND').messages({
        'any.only': 'dialMethod must be PREDICTIVE, PROGRESSIVE, PREVIEW or INBOUND',
        'string.empty': 'dialMethod cannot be empty',
        'any.required': 'dialMethod is required',
    }),
    dialerSetting: Joi.object({
        preview_time: Joi.number().integer().min(0).default(30),
        ringing_agent_time: Joi.number().integer().min(0).default(30),
        wrapup_time: Joi.number().integer().min(0).default(30),
        max_ring_time: Joi.number().integer().min(0).default(30),
        max_attempt_per_record: Joi.number().integer().min(1).default(1),
        default_retry_period: Joi.number().integer().min(1).default(3),
        default_retry_period_type: Joi.string().valid('min', 'hour', 'sec').default('min'),
        agent_contact_limit: Joi.number().integer().allow(null).default(null),

        /* Pacing, read by the dialer engine. Progressive ignores the per-agent ratio
           and the abandon target (it always dials one call per idle agent). */
        max_lines: Joi.number().integer().min(0).max(500).allow(null).default(0),
        max_calls_per_agent: Joi.number().min(1).max(15).allow(null).default(3),
        target_abandon_rate: Joi.number().min(0.1).max(3).allow(null).default(3)
            .messages({ "number.max": "The abandon rate cap cannot be above 3% (the legal limit over 30 days)." }),
        compliance_abandon_seconds: Joi.number().integer().min(0).max(60).allow(null).default(2),

        answering_detection_machine: Joi.object({
            enabled: Joi.boolean().default(false),
            type: Joi.string().valid('VOICEMAIL', 'HANGUP', 'TRANSFER').allow(''),
            value: Joi.string().uuid().allow(''),
            label: Joi.string().allow('')
        }).unknown(true),

        auto_answering: Joi.object({
            enable: Joi.boolean().default(false),
            enabled: Joi.boolean().default(false), // Included both as per your JSON
            timeout: Joi.number().integer().min(0).default(2)
        }).unknown(true)
    })
        /* Tolerate dialer settings this schema has not been taught yet, for the
           same reason the queue settings object does. Joi rejects unknown keys
           by default, so a field the website added here was not quietly
           ignored - the entire campaign save was refused with a 422 naming one
           key. The named fields keep their validation; anything beyond them is
           stored rather than rejected, so a website release can no longer take
           campaign saving down while it waits for a matching backend deploy. */
        .unknown(true),
    settings: Joi.object().min(1).messages({
        'object.base': 'settings should be an object',
        'object.min': 'settings cannot be empty',
        'any.required': 'settings is required',
    }),
    userDetail: userDetailSchema,
};

const createSchema = Joi.object({
    ...baseFields,
    name: baseFields.name.required(),
    siteId: baseFields.siteId.required(),
    groupId: baseFields.groupId.required(),
    callerId: baseFields.callerId.required(),
    dialMethod: baseFields.dialMethod.required(),
    settings: baseFields.settings.required(),
});

// Define schema with all fields optional (update)
const updateSchema = Joi.object({
    ...baseFields,
    campaignStatus: baseFields.campaignStatus.required(),
});
// Final schema with condition
export const upsertCampaignValidation = Joi.object()
    .custom((value, helpers) => {
        if (value.campaignId) {
            const { error } = updateSchema.validate(value);
            if (error) return helpers.error('any.custom', { message: error.message });
        } else {
            const { error } = createSchema.validate(value);
            if (error) return helpers.error('any.custom', { message: error.message });
        }
        return value;
    })
    .messages({
        'any.custom': '{{#message}}',
    });

/* ===== Campaign upsert schema ends ===== */


export const deleteCampaignValidation = Joi.object().options({
    abortEarly: false
}).keys({
    campaignId: Joi.string().empty().required().messages({
        "string.base": "campaignId is a required field.",
        "string.empty": "campaignId is a required field.",
        "any.required": "campaignId is a required field."
    }),
    userDetail: userDetailSchema
});

export const campaignDetailByIdValidation = Joi.object().options({ abortEarly: false }).keys({
    campaignId: Joi.string().hex().length(24).required(),
    userDetail: userDetailSchema
}).unknown(false);

export const changeStateValidation = Joi.object().options({
    abortEarly: false
}).keys({
    campaignId: Joi.string().empty().required().messages({
        "string.base": "campaignId is a required field.",
        "string.empty": "campaignId is a required field.",
        "any.required": "campaignId is a required field."
    }),
    campaignStatus: Joi.string().valid('NEW', 'PROCESSING', 'PAUSE', 'COMPLETED', 'RESCHEDULED').required(),
    userDetail: userDetailSchema,
});

export const randomLeadValidation = Joi.object().options({
    abortEarly: false
}).keys({
    campaignId: Joi.string().empty().required().messages({
        "string.base": "campaignId is a required field.",
        "string.empty": "campaignId is a required field.",
        "any.required": "campaignId is a required field."
    }),
    contactLimit: Joi.number().integer().min(1).default(1),
    userDetail: userDetailSchema
});

export const memberCampaignListValidation = paginationSchema.append({
    // memberId: Joi.string().allow('').optional()
});

export const memberCampaignLeadListValidation = paginationSchema.append({
    // memberId: Joi.string().allow('').optional()
});

export const validateAssignedLeadValidation = Joi.object().options({
    abortEarly: false,
}).keys({
    campaignId: Joi.string().hex().length(24).required(),
    campaignNumberId: Joi.string().hex().length(24).required(),
    userDetail: userDetailSchema,
}).unknown(false);

export const activeCampaignListValidation = paginationSchema.append({
    // No extra fields for now
});

const retrySipcallIdItem = Joi.alternatives().try(
    Joi.string().trim().min(1),
    Joi.object({
        sipcallId: Joi.string().trim().min(1).optional(),
        sipcallID: Joi.string().trim().min(1).optional(),
    }).or("sipcallId", "sipcallID")
);

export const retryCallLogListValidation = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(200).default(25),
    sort: Joi.object({
        key: Joi.string().required(),
        desc: Joi.boolean().required()
    }).optional(),
    sipcallIds: Joi.array().items(retrySipcallIdItem).min(1).required(),
    userDetail: userDetailSchema
}).unknown(false);

export const contactActivityNoteSave = Joi.object().options({ abortEarly: false }).keys({
    contact_uuid: Joi.string().allow(null, ""),
    campaign_number_id: Joi.string().allow(null, ""),
    campaign_detail: Joi.object().allow(null, ""),
    call_id: Joi.string().allow(null, ""),
    sipcall_id: Joi.string().allow(null, ""),
    creator_uuid: Joi.string().allow(null, ""),
    note: Joi.object().allow(null, ""),
    phone: Joi.string().allow(null, ""),
    disposition: Joi.object().allow(null, ""),
    callback_scheduled_date: Joi.string().allow(null, ""),
    userDetail: userDetailSchema
});


