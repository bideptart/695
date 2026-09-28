import Joi from "joi";

const userDetailSchema = Joi.object().unknown(true).optional();

// Schema for each day of the week
const dayScheduleSchema = Joi.object({
    open: Joi.boolean().required(),
    start: Joi.string().allow(""),
    end: Joi.string().allow(""),
    is_checked: Joi.boolean().default(false)
});

// Schema for actions (closed hours and holidays)
const actionSchema = Joi.object({
    type: Joi.string().allow("").required(),
    label: Joi.string().allow("").required(),
    value: Joi.string().allow("").required(),
    enabled: Joi.boolean().required(),
    personal: Joi.boolean().required(),
    type_label: Joi.string().allow(""),
    value_label: Joi.string().allow("")
});

// Schema for common label/value objects (timezone, country, etc.)
const labelValueSchema = Joi.object({
    label: Joi.string().required().messages({
        "any.required": "Incoming label is required",
        "string.empty": "Incoming label cannot be empty"
    }),
    value: Joi.boolean().required().messages({
        "any.required": "Incoming value is required",
        "string.empty": "Incoming value cannot be empty"
    }),
});
const timezone_code_label_value_schema = Joi.object({
    label: Joi.string().required().messages({
        "any.required": "Timezone label is required",
        "string.empty": "Timezone label cannot be empty"
    }),
    value: Joi.string().required().messages({
        "any.required": "Timezone value is required",
        "string.empty": "Timezone value cannot be empty"
    }),
});

const country_code_label_value_schema = Joi.object({
    label: Joi.string().required().messages({
        "any.required": "Country code label is required",
        "string.empty": "Country code label cannot be empty"
    }),
    value: Joi.string().required().messages({
        "any.required": "Country code value is required",
        "string.empty": "Country code value cannot be empty"
    }),
});

const country_label_value_schema = Joi.object({
    label: Joi.string().required().messages({
        "any.required": "Country label is required",
        "string.empty": "Country label cannot be empty"
    }),
    value: Joi.string().required().messages({
        "any.required": "Country value is required",
        "string.empty": "Country value cannot be empty"
    }),
});

//Setting Json

const settingsSchema = Joi.object({
    operational_hours: Joi.object({
        type: Joi.string().required(),
        value: Joi.object({
            monday: dayScheduleSchema.required(),
            tuesday: dayScheduleSchema.required(),
            wednesday: dayScheduleSchema.required(),
            thursday: dayScheduleSchema.required(),
            friday: dayScheduleSchema.required(),
            saturday: dayScheduleSchema.required(),
            sunday: dayScheduleSchema.required()
        }).required(),
        holidays: Joi.array().items(Joi.any()),
        regional: Joi.object({
            timezone: timezone_code_label_value_schema.required(),
            time_format: Joi.number().valid(12, 24).required(),
            country_code: country_code_label_value_schema.required(),
            country: country_label_value_schema.required()
        }).required(),
        closed_hour_action: actionSchema.required(),
        holidays_action: actionSchema.required()
    }).required(),

    recording: Joi.object({
        on_demand: Joi.object({
            enabled: Joi.boolean().required(),
            recording_on: Joi.string().allow("").messages({ "any.required": "On demand recording on key is required" }),
            recording_Off: Joi.string().allow("").messages({ "any.required": "On demand recording Off key is required" })
        }).required(),
        automatic: Joi.object({
            enabled: Joi.boolean().required(),
            label: Joi.string().allow("").required().messages({ "any.required": "Automatic label key is required" }),
            value: Joi.string().allow("").required().messages({ "any.required": "Automatic value key is required", }),
            recording_on: Joi.string().allow("").messages({ "any.required": "Automatic recording on key is required", })
        }).required()
    }).required(),

    display_number: Joi.object({
        incoming: labelValueSchema.required(),
        masking: Joi.object({
            type: Joi.string().allow("").required().messages({ "any.required": "Masking type key is required" }),
            label: Joi.string().allow("").required().messages({ "any.required": "Masking label key is required" }),
            value: Joi.string().allow("").required().messages({ "any.required": "Masking value key is required", })
        }).required()
    }).required(),
    ai_call_monitoring: Joi.boolean().allow(null, '').optional(),
    transcription: Joi.boolean().allow(null, '').optional(),
    wrapup_time: Joi.number().required(),
    skills: Joi.array().items(Joi.string()).default([]).optional(),

    // Ring Strategy Validation
    ring_strategy: Joi.object({
        value: Joi.string().required(),
        leave_room_if_no_agent: Joi.boolean().required(),
        max_wait_time: Joi.object({
            callers: Joi.number().required(),
            queue_timeout: Joi.number().required(),
            after_max_wait_time: Joi.object({
                type: Joi.string().required(),
                value: Joi.string().required(),
                name: Joi.string().allow('').required(), // name is required but can be empty string
                personal: Joi.boolean().required()
            }).required()
        }).required()
    }).required(),

    media: Joi.object({
        welcome: Joi.object({
            enabled: Joi.boolean().required(),
            label: Joi.string().allow("").required().messages({ "any.required": "Media Welcome label key is required" }),
            value: Joi.string().allow("").required().messages({ "any.required": "Media Welcome value key is required", })
        }).required(),
        hold: Joi.object({
            enabled: Joi.boolean().required(),
            label: Joi.string().allow("").required().messages({ "any.required": "Media Hold label key is required" }),
            value: Joi.string().allow("").required().messages({ "any.required": "Media Hold value key is required", })
        }).required(),
        waiting: Joi.object({
            enabled: Joi.boolean().required(),
            label: Joi.string().allow("").required().messages({ "any.required": "Media waiting label key is required" }),
            value: Joi.string().allow("").required().messages({ "any.required": "Media waiting value key is required", })
        }).required(),
        ring_tone: Joi.object({
            enabled: Joi.boolean().required(),
            label: Joi.string().allow("").required().messages({ "any.required": "Media ring tone label key is required" }),
            value: Joi.string().allow("").required().messages({ "any.required": "Media ring tone value key is required", })
        }).required(),
        no_agent_available: Joi.object({
            enabled: Joi.boolean().required(),
            label: Joi.string().allow("").required().messages({ "any.required": "Media no agent available label key is required" }),
            value: Joi.string().allow("").required().messages({ "any.required": "Media no agent available value key is required", })
        }).required(),
        all_agent_busy: Joi.object({
            enabled: Joi.boolean().required(),
            label: Joi.string().allow("").required().messages({ "any.required": "Media all agent busy label key is required" }),
            value: Joi.string().allow("").required().messages({ "any.required": "Media all agent busy value key is required", })
        }).required(),

        /* The message replayed to a caller who is still holding, and how often.
           Optional, because every queue saved before this key existed has no
           delay greeting and must still validate. */
        delay: Joi.object({
            enabled: Joi.boolean(),
            label: Joi.string().allow(""),
            value: Joi.string().allow(""),
            interval_seconds: Joi.number().integer().min(30).max(600)
        }).unknown(true).optional(),

    })
        /* Same reasoning as the `.unknown(true)` on the settings object below.
           `media` is the one part of settings the admin UI keeps adding to, and
           until now an unlisted greeting did not mean that greeting was ignored
           — it meant the whole queue save returned 422 and nobody could save a
           queue at all, whatever they had actually changed. `delay` did exactly
           that. The six named greetings keep their validation. */
        .unknown(true)
        .required(),

    /* Regional settings — timezone, country and 12/24h format.
       Sent as {label, value} select objects, or as a bare number for the time
       format, so each field is accepted as-is rather than pinned to one shape. */
    regional: Joi.object({
        timezone: Joi.any(),
        country_code: Joi.any(),
        country: Joi.any(),
        time_format: Joi.any(),
        override: Joi.boolean(),
    }).unknown(true).optional(),

    /* What the caller hears and is offered while waiting. */
    waiting: Joi.object({
        announce_position: Joi.boolean(),
        announce_wait_time: Joi.boolean(),
        delay_interval_seconds: Joi.number(),
        callback: Joi.object({
            enabled: Joi.boolean(),
            offer_after_callers: Joi.number(),
            offer_after_minutes: Joi.number(),
            max_attempts: Joi.number(),
            retry_after_minutes: Joi.number(),
            expires_after_hours: Joi.number(),
        }).unknown(true),
    }).unknown(true).optional(),

    /* Wrap-up prompt mode, last-agent routing and the service level target. */
    after_call: Joi.object({
        wrapup_prompt: Joi.string().allow("", null),
        last_agent: Joi.object({
            mode: Joi.string().allow("", null),
            window_hours: Joi.number(),
        }).unknown(true),
        service_level: Joi.object({
            enabled: Joi.boolean(),
            percent: Joi.number(),
            seconds: Joi.number(),
        }).unknown(true),
    }).unknown(true).optional(),

    /* Widening the ring through member tiers after a delay. */
    escalation: Joi.object({
        enabled: Joi.boolean(),
        widen_after_seconds: Joi.number(),
    }).unknown(true).optional(),
})
    /* Tolerate settings this schema has not been taught yet.
     *
     * Joi rejects unknown keys by default, and this object is validated with no
     * allowUnknown. That made every new setting a breaking change: the moment the
     * admin UI sent a field this file did not list, the whole save returned 422
     * and the queue could not be saved at all — not the new field ignored, the
     * entire request refused. `regional`, `waiting`, `after_call` and `escalation`
     * were all in that state, which is why they are declared above.
     *
     * The named fields keep their validation. Anything beyond them is stored
     * rather than rejected, so a frontend release can no longer take queue saving
     * down while it waits for a matching backend deploy. Settings are a
     * configuration blob, not untrusted input reaching a query — the cost of an
     * unexpected key being stored is far lower than the cost of an outage. */
    .unknown(true);

const userSchema = Joi.object({
    extension: Joi.string().required(),
    name: Joi.string().allow("").required(),
    email: Joi.string().email().required(),
    profile: Joi.any().allow(null), // Allows null or any profile data
    role: Joi.string().required(),
    user_uuid: Joi.string().required(),
    skills: Joi.array().items(Joi.string()).optional(),
    timeout: Joi.number().optional(),
    /* Which ring this person is in when the queue widens (1 rings first), and
       how well they handle this queue's work, 0-100. Both set on the website;
       both were refused here, so a queue save failed the moment either was
       touched. Bounds match MEMBER_TIERS and the rating input there. */
    tier: Joi.number().integer().min(1).max(3).optional(),
    rating: Joi.number().min(0).max(100).optional(),
    /* Set by queue/member/state when the person is suspended or removed; a
       website that sends the roster back unchanged must not be refused. */
    suspended_member: Joi.any().optional()
});

export const memberStateValidation = Joi.object().options({ abortEarly: false }).keys({
    user_uuid: Joi.string().trim().min(1).required(),
    extension: Joi.string().trim().allow("", null).optional(),
    action: Joi.string().valid("suspend", "restore", "remove").required(),
    reason: Joi.string().trim().max(64).allow("", null).optional()
});

export const createQueueValidation = Joi.object().options({ abortEarly: false }).keys({
    name: Joi.string().empty().required().messages({
        "string.base": "Call Queue name is required.",
        "string.empty": "Call Queue name is required.",
        "any.required": "Call Queue name is required.",
    }),
    extension: Joi.string().empty().required().messages({
        "string.base": "Call Queue extension is required.",
        "string.empty": "Call Queue extension is required.",
        "any.required": "Call Queue extension is required.",
    }),
    description: Joi.string().allow(null, "").min(10).optional().messages({
        "string.base": "Description must be a string.",
        "string.min": "Description must be at least 10 characters long."
    }),
    site: Joi.object().required().messages({
        "object.base": "Site should be of type object",
        "object.empty": "Site can not be empty",
        "any.required": "Site is required",
    }),
    settings: settingsSchema,
    agentDisposition: Joi.array().items(
        Joi.object({
            _id: Joi.string().regex(/^[0-9a-fA-F]{24}$/).required(),
            disposition: Joi.object({
                name: Joi.string().required(),
            }).required()
        })
    ),
    script: Joi.string().allow(null, ""),
    members: Joi.array()
        .items(userSchema)
        .min(1)
        .unique('user_uuid')
        .required()
        .messages({
            "array.base": "Members must be a list/array, not a string.",
            "array.min": "At least one member must be added.",
            "any.required": "Members list is required."
        }),

    manager: userSchema.required().messages({
        "any.required": "Manager information is required."
    }),
    script_data: Joi.string().optional(),
    language: Joi.string().optional(),
    uuid: Joi.string().optional(),
    userDetail: userDetailSchema
});

export const queueUuIdValidation = Joi.object().options({ abortEarly: false }).keys({
    uuid: Joi.string().empty().required().messages({
        "string.base": 'Call Queue uuid is required',
        'array.empty': 'Call Queue uuid is required',
        'any.required': 'Call Queue uuid is required',
    }),
    userDetail: userDetailSchema
});

export const publicQueueInfoValidation = Joi.object().options({ abortEarly: false }).keys({
    queue_uuid: Joi.string().empty().required().messages({
        "string.base": 'Call Queue uuid is required',
        'array.empty': 'Call Queue uuid is required',
        'any.required': 'Call Queue uuid is required',
    }),
});

export const agentStatusValidation = Joi.object({
    queue_uuid: Joi.string().messages({
        "string.base": "Call Queue uuid must be a string",
        "string.empty": "Call Queue uuid cannot be empty",
    }),

    campaign_uuid: Joi.string().messages({
        "string.base": "Campaign uuid must be a string",
        "string.empty": "Campaign uuid cannot be empty",
    }),

    status: Joi.string().required().messages({
        "string.base": "Status must be a string",
        "string.empty": "Status is required",
        "any.required": "Status is required",
    }),

    state: Joi.string().required().messages({
        "string.base": "State must be a string",
        "string.empty": "State is required",
        "any.required": "State is required",
    }),
    userDetail: userDetailSchema,
})
    .or('queue_uuid', 'campaign_uuid')
    .options({ abortEarly: false })
    .messages({
        "object.missing": "Either Call Queue uuid or Campaign uuid is required",
    });



