import Joi from "joi";

const allowedFields = ['phone', 'tag', "gender", "id", "client_uuid"];
const strictFilters = Joi.array().items(
    Joi.object({
        key: Joi.string().valid(...allowedFields).required(),
        value: Joi.alternatives().try(Joi.string(), Joi.number(), Joi.boolean()).required()
    })
);
const crmSchema = Joi.array().items(Joi.object().unknown(true)).optional();
const crmDetailsSchema = Joi.object().unknown(true).optional();

export const paginationSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(200).default(25),
    search: Joi.string().allow('').trim().optional(),
    client_uuid: Joi.string().trim().optional().allow(null, ""),
    sort: Joi.object({
        key: Joi.string().required(),
        desc: Joi.boolean().required()
    }).optional(),

    // Strict filters validation
    filters: strictFilters,
    isLeadList: Joi.boolean().optional(),
    groupId: Joi.string().optional()
}).unknown(false);

export const createContactValidation = Joi.object({
    contact_uuid: Joi.string().optional(),
    name: Joi.object({
        first: Joi.string().trim().required().messages({
            "string.empty": "First name is required",
            "any.required": "First name is required",
        }),
        /* One name is enough: "Plumber" or "Mum" is a real contact. */
        last: Joi.string().trim().allow(null, "").optional(),
    }).required(),

    contact: Joi.object({
        email: Joi.string()
            .trim()
            .lowercase()
            .email({ minDomainSegments: 2, tlds: { allow: false } })
            .allow(null, "")
            .optional(),

        phone: Joi.string()
            .pattern(/^[0-9+\-()\s]{10,15}$/)
            .required()
            .trim()
            .messages({
                "string.pattern.base": "Please enter valid phone number.",
                "any.required": "Phone is required.",
            }),
        phones: Joi.array()
            .items(
                Joi.object({
                    label: Joi.string().trim().allow(null, "").optional(),
                    number: Joi.string().pattern(/^[0-9+\-()\s]{6,20}$/).trim().required(),
                })
            )
            .optional(),
    }).required(),

    profile: Joi.object({
        gender: Joi.string().valid("M", "F", "O").allow(null, "").messages({
            "any.only": "Gender must be Male, Female, or Other.",
        }),

        dob: Joi.date().less("now").allow(null, "").messages({
            "date.base": "Please enter a valid date (YYYY-MM-DD).",
            "date.less": "Date of birth cannot be in the future.",
        }),

        title: Joi.string().allow(null, ""),
        company: Joi.string().allow(null, ""),
        webpage: Joi.string().allow(null, ""),

        contactPic: Joi.string()
            .pattern(/^(?!https?:\/\/).*/i)
            .allow(null, "")
            .messages({
                "string.pattern.base": "Contact picture must not be a URL",
            }),
    }).optional(),

    address: Joi.object({
        street: Joi.string().allow(null, ""),
        city: Joi.string().allow(null, ""),
        state: Joi.string().allow(null, ""),
        zipcode: Joi.string().allow(null, ""),
        country: Joi.object().allow(null, {}),
    }).optional(),

    social: Joi.object({
        twitter: Joi.string().allow(null, ""),
        facebook: Joi.string().allow(null, ""),
        linkedin: Joi.string().allow(null, ""),
    }).optional(),

    system: Joi.object({
        domain: Joi.string().allow(null, ""),
        extension: Joi.string().allow(null, ""),
    }).optional(),

    meta: Joi.object({
        createdBy: Joi.string().allow(null, ""),
        updatedBy: Joi.array().items(Joi.string()).default([]),
    }).optional(),

    groupMeta: Joi.alternatives().try(
        Joi.object({
            id: Joi.string().optional(),
            source: Joi.string().valid("CONTACT", "LEAD").allow(null, ""),
        }),
        Joi.array().items(
            Joi.object({
                id: Joi.string().optional(),
                source: Joi.string().valid("CONTACT", "LEAD").allow(null, ""),
            })
        )
    ).optional(),

    is_vip: Joi.boolean().default(false).optional(),
    is_blocked: Joi.boolean().default(false).optional(),
    is_dnc: Joi.boolean().default(false).optional(),
    client_uuid: Joi.string().trim().optional().allow(null, ""),
    crm: crmSchema,
    crm_details: crmDetailsSchema,
    mode: Joi.string().allow(null, ""),
    modeUuid: Joi.string().allow(null, ""),
    agencyId: Joi.string().allow(null, ""),
    belongsTo: Joi.string().allow("").optional(),
    type: Joi.string().optional()
}).options({ abortEarly: false });

const bulkContactItemSchema = Joi.object({
    contact_uuid: Joi.string().optional(),
    name: Joi.object({
        first: Joi.string().trim().allow(""),
        last: Joi.string().trim().allow(""),
    }).required(),
    contact: Joi.object({
        email: Joi.string()
            .trim()
            .lowercase()
            .email({ minDomainSegments: 2, tlds: { allow: false } })
            .allow(null, "")
            .optional(),
        phone: Joi.string()
            .pattern(/^[0-9+\-()\s]{10,15}$/)
            .trim()
            .allow(null, "")
            .optional()
            .messages({
                "string.pattern.base": "Please enter valid phone number.",
            }),
    }).required(),
    profile: Joi.object({
        gender: Joi.string().valid("M", "F", "O").allow(null, ""),
        dob: Joi.date().less("now").allow(null, ""),
        title: Joi.string().allow(null, ""),
        company: Joi.string().allow(null, ""),
        webpage: Joi.string().allow(null, ""),
        contactPic: Joi.string()
            .pattern(/^(?!https?:\/\/).*/i)
            .allow(null, ""),
    }).optional(),
    address: Joi.object({
        street: Joi.string().allow(null, ""),
        city: Joi.string().allow(null, ""),
        state: Joi.string().allow(null, ""),
        zipcode: Joi.string().allow(null, ""),
        country: Joi.object().allow(null, {}),
    }).optional(),
    social: Joi.object({
        twitter: Joi.string().allow(null, ""),
        facebook: Joi.string().allow(null, ""),
        linkedin: Joi.string().allow(null, ""),
    }).optional(),
    system: Joi.object({
        domain: Joi.string().allow(null, ""),
        extension: Joi.string().allow(null, ""),
    }).optional(),
    crm: crmSchema,
    mode: Joi.string().allow(null, ""),
    modeUuid: Joi.string().allow(null, ""),
    agencyId: Joi.string().allow(null, ""),
    belongsTo: Joi.string().allow(null, ""),
    type: Joi.string().valid("CONTACT", "LEAD").optional(),
    is_vip: Joi.boolean().optional(),
    is_blocked: Joi.boolean().optional(),
    is_dnc: Joi.boolean().optional(),
});

export const bulkCreateContactValidation = Joi.object({
    contacts: Joi.array().items(bulkContactItemSchema).min(1).optional(),
    contact: Joi.array().items(bulkContactItemSchema).min(1).optional(),
    belongsTo: Joi.string().optional(),
    type: Joi.string().optional(),
    is_vip: Joi.boolean().default(false).optional(),
    is_blocked: Joi.boolean().default(false).optional(),
    is_dnc: Joi.boolean().default(false).optional(),
    crm: crmSchema,
    mode: Joi.string().allow(null, ""),
    modeUuid: Joi.string().allow(null, ""),
    agencyId: Joi.string().allow(null, ""),
    system: Joi.object({
        domain: Joi.string().allow(null, ""),
        extension: Joi.string().allow(null, ""),
    }).optional(),
}).or("contacts", "contact")
    .options({ abortEarly: false });

export const addAiContact = Joi.object().options({ abortEarly: false }).keys({
    company_uuid: Joi.string().empty().required().trim(true).messages({
        "string.base": "Company UUID is required",
        "string.empty": "Company UUID is required",
        "any.required": "Company UUID is required",
    }),
    domain: Joi.string().empty().required().trim(true).messages({
        "string.base": "Domain is required",
        "string.empty": "Domain is required",
        "any.required": "Domain is required",
    }),
    db_name: Joi.string().required(),
    ai_user_id: Joi.string().allow(null, ""),
    call_uuid: Joi.string().allow(null, ""),
    first_name: Joi.string().empty().required().trim(true).messages({
        "string.base": "First name is required",
        "string.empty": "First name is required",
        "any.required": "First name is required",
    }),
    last_name: Joi.string().empty().required().trim(true).messages({
        "string.base": "Last name is required",
        "string.empty": "Last name is required",
        "any.required": "Last name is required",
    }),
    email: Joi.string().allow(null, ""),
    // email: Joi.string().email({ tlds: { allow: false } }).allow(null, "").trim(true).external(async (value) => {
    //     if (!value) return;
    //     if (await isEmailExists(value)) {
    //         throw new Error('Email already exists');
    //     }
    // }).messages({
    //     "string.email": "Please enter valid email address",
    // }),
    // phone: Joi.string().empty().required().trim(true).external(async (value) => {
    //     if (await isPhoneExists(value)) {
    //         throw new Error('Phone already exists');
    //     }
    // }).messages({
    //     "string.base": "Phone is required",
    //     "string.empty": "Phone is required",
    //     "any.required": "Phone is required",
    // }),
    phone: Joi.string().optional(),
    gender: Joi.string().valid('M', 'F', 'O').allow(null, "").messages({
        "any.only": "Gender must be one of M, F, or O",
    }),
    dob: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(null, "").messages({
        "string.pattern.base": "DOB must be in YYYY-MM-DD format",
    }),
    company: Joi.string().allow(null, ""),
    address: Joi.array().allow(null, ""),
    notes: Joi.string().allow(null, ""),
    webpage: Joi.string().allow(null, ""),
    contact_pic: Joi.string().pattern(/^(?!https?:\/\/).*/i).allow(null, "").messages({
        "string.pattern.base": "Contact picture must not be a URL",
    }),

    // mode: Joi.string().valid("ivr", "extension", "department").allow(null, "").messages({
    //     "any.only": 'Mode must be one of ivr, extension, or department',
    // }),
    title: Joi.string().allow(null, ""),
    socialMedia: Joi.array().allow(null, ""),
    pushContactWhichCrm: Joi.array().allow(null, ""),
    fetchContactWhichCrm: Joi.array().allow(null, ""),
    mode: Joi.string().allow(null, ""),
    mode_uuid: Joi.string().allow(null, ""),
    api_key: Joi.string().allow(null, "")
});

export const contactInfoValidation = Joi.object().options({ abortEarly: false }).keys({
    phone: Joi.string().empty().required().messages({
        "string.base": 'Phone is required',
        'array.empty': 'Phone is required',
        'any.required': 'Phone is required',
    }),
    type: Joi.string().valid("CONTACT", "LEAD").optional(),
});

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
    callback_scheduled_date: Joi.string().allow(null, "")
});

export const contactActivityList = Joi.object().options({ abortEarly: false }).keys({
    contact_id: Joi.string().empty().trim(true).messages({
        "string.base": "Contact ID is required",
        "string.empty": "Contact ID is required",
        "any.required": "Contact ID is required",
    }),

    phone: Joi.string().empty().trim(true).messages({
        "string.base": "Phone is required",
        "string.empty": "Phone is required",
        "any.required": "Phone is required",
    }),
    page: Joi.number().allow(null, ""),
    limit: Joi.number().allow(null, ""),
    sort: Joi.object().allow(null, ""),
    filter: Joi.array().allow(null, ""),
    filter_date: Joi.object().allow(null, ""),
}).xor('contact_id', 'phone')
    .options({ abortEarly: false });

export const contactGroupAddValidation = Joi.object({
    groupName: Joi.string().trim().required().messages({
        "string.empty": "Group name is required.",
        "any.required": "Group name is required.",
    }),
    description: Joi.string().trim().allow(null, ""),
    siteId: Joi.string().trim().allow(null, ""),
    groupMode: Joi.string().valid("STATIC", "SMART").default("STATIC"),
    isActive: Joi.boolean().optional(),
    sortOrder: Joi.number().integer().min(0).optional(),
    contactIds: Joi.array().items(Joi.string().trim()).default([]),
    leadIds: Joi.array().items(Joi.string().trim()).default([]),
    idsToBeRemoved: Joi.array().items(Joi.string().trim()).default([]),
    filterCriteria: Joi.object().unknown(true).allow(null),
    groupId: Joi.string().optional(),
    client_uuid: Joi.string().trim().optional().allow(null, ""),
    type: Joi.string().optional()
}).options({ abortEarly: false });

export const contactGroupDeleteValidation = Joi.object({
    groupId: Joi.string().trim().required().messages({
        "string.empty": "Group ID is required.",
        "any.required": "Group ID is required.",
    }),
    type: Joi.string().valid("CONTACT", "LEAD").optional(),
}).options({ abortEarly: false });

export const contactGroupContactLeadListValidation = Joi.object({
    groupId: Joi.string().trim().required().messages({
        "string.empty": "Group ID is required.",
        "any.required": "Group ID is required.",
    }),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).default(100),
}).options({ abortEarly: false });

export const contactGroupExportValidation = Joi.object({
    groupId: Joi.string().trim().required().messages({
        "string.empty": "Group ID is required.",
        "any.required": "Group ID is required.",
    }),
    format: Joi.string().valid("csv", "xlsx").optional(),
    type: Joi.string().valid("CONTACT", "LEAD").optional(),
}).options({ abortEarly: false });


export const contactUuIdValidation = Joi.object().options({ abortEarly: false }).keys({
    contact_uuid: Joi.array()
        .items(
            Joi.string().required().messages({
                "string.base": "Contact ID must be a string",
                "string.empty": "Contact ID is required",
                "any.required": "Contact ID is required",
            })
        )
        .min(1)
        .required()
        .messages({
            "array.base": "Contact IDs must be an array",
            "array.min": "At least one Contact ID is required",
            "any.required": "Contact IDs are required",
        }),
    crm_details: crmDetailsSchema,
});


export const contactSearchValidation = Joi.object().options({ abortEarly: false }).keys({
    phone: Joi.string().empty().required().messages({
        "string.base": 'Phone is required',
        'array.empty': 'Phone is required',
        'any.required': 'Phone is required',
    }),
    company_uuid: Joi.string().empty().required().messages({
        "string.base": 'Company ID is required',
        'array.empty': 'Company ID is required',
        'any.required': 'Company ID is required',
    }),
    db_name: Joi.string().empty().required().messages({
        "string.base": 'Database name is required',
        'array.empty': 'Database name is required',
        'any.required': 'Database name is required',
    }),
    type: Joi.string().valid("LEAD", "CONTACT").optional(),
});


export const contactSourceUpdate = Joi.object().options({ abortEarly: false }).keys({
    contact_uuid: Joi.string().required().messages({
        "string.base": "Contact ID must be a string",
        "string.empty": "Contact ID is required",
        "any.required": "Contact ID is required",
    }),
    source: Joi.string().valid("LEAD", "CONTACT").required()
});
/* The block list. A number is anything a person can type; the repository
   reads it in the company's country and refuses what cannot be blocked. */
const blockedKind = Joi.string().valid("number", "prefix", "anonymous");
const blockedScope = Joi.string().valid("calls", "messages", "both");
const blockedTreatment = Joi.string().valid("reject", "voicemail", "spam");
const blockedLine = Joi.string().valid("company", "personal", "shared");

export const blockedListValidation = Joi.object({
    search: Joi.string().trim().allow("", null).optional(),
    line: Joi.string().valid("company", "personal", "all").optional(),
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(1000).optional(),
});

export const blockedAddValidation = Joi.object({
    numbers: Joi.array().items(Joi.string().trim().max(40)).max(500).optional(),
    kind: blockedKind.optional(),
    scope: blockedScope.optional(),
    treatment: blockedTreatment.optional(),
    line: blockedLine.optional(),
    /* shared only: the lines the block protects. The gateway has already
       checked they are within the caller's reach. */
    dids: Joi.array().items(Joi.string().trim().max(24)).max(200).optional(),
    label: Joi.string().trim().max(120).allow("", null).optional(),
    reason: Joi.string().trim().max(60).allow("", null).optional(),
    note: Joi.string().trim().max(500).allow("", null).optional(),
    source: Joi.string().trim().max(40).allow("", null).optional(),
    country: Joi.string().trim().length(2).optional(),
}).custom((value, helpers) => {
    if (value.kind !== "anonymous" && !(Array.isArray(value.numbers) && value.numbers.length)) {
        return helpers.error("any.custom", { message: "Enter a number to block." });
    }
    return value;
}).messages({ "any.custom": "Enter a number to block." });

export const blockedUpdateValidation = Joi.object({
    id: Joi.string().trim().required(),
    scope: blockedScope.optional(),
    treatment: blockedTreatment.optional(),
    label: Joi.string().trim().max(120).allow("", null).optional(),
    reason: Joi.string().trim().max(60).allow("", null).optional(),
    note: Joi.string().trim().max(500).allow("", null).optional(),
});

export const blockedRemoveValidation = Joi.object({
    ids: Joi.array().items(Joi.string().trim()).min(1).max(500).required(),
});

export const contactTagUpdateValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        contact_uuid: Joi.array()
            .items(
                Joi.string().required().messages({
                    "string.base": "Contact ID must be a string",
                    "string.empty": "Contact ID is required",
                    "any.required": "Contact ID is required",
                })
            )
            .min(1)
            .required()
            .messages({
                "array.base": "Contact IDs must be an array",
                "array.min": "At least one Contact ID is required",
                "any.required": "Contact IDs are required",
            }),

        tag: Joi.string()
            .valid("STANDARD", "VIP", "BLOCK", "DNC")
            .required()
            .messages({
                "any.only": "Tag must be STANDARD, VIP, DNC, OR BLOCK",
                "any.required": "Tag is required.",
                "string.empty": "Tag is required.",
            }),
    });

const contactSyncItemSchema = Joi.object({
    name: Joi.string()
        .trim()
        .allow('', null)
        .default('Unknown'),

    phone: Joi.string()
        .trim()
        .required()
        .messages({
            'string.empty': 'Phone number is required for syncing.',
            'any.required': 'Phone number is a mandatory field.'
        }),

    email: Joi.string()
        .email()
        .lowercase()
        .trim()
        .allow('', null),

    external_id: Joi.string().optional()
});

export const ContactSyncSchema = Joi.alternatives().try(
    contactSyncItemSchema,
    Joi.array().items(contactSyncItemSchema).min(1)
);


/* Add or remove one number on a saved contact (the "add to existing contact"
   action on any unknown number). */
export const contactPhoneAddValidation = Joi.object().options({ abortEarly: false }).keys({
    contact_id: Joi.string().trim().required(),
    phone: Joi.string().pattern(/^[0-9+\-()\s]{6,20}$/).trim().required().messages({
        "string.pattern.base": "Please enter valid phone number.",
        "any.required": "Phone is required.",
    }),
    label: Joi.string().trim().allow(null, "").optional(),
});

export const contactPhoneRemoveValidation = Joi.object().options({ abortEarly: false }).keys({
    contact_id: Joi.string().trim().required(),
    phone: Joi.string().trim().required(),
});
