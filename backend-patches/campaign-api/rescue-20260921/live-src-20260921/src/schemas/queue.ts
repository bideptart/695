{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.agentStatusValidation = exports.agentDutyListValidation = exports.agentDutyValidation = exports.publicQueueInfoValidation = exports.queueUuIdValidation = exports.createQueueValidation = exports.memberStateValidation = void 0;
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
const userDetailSchema = joi_1.default.object().unknown(true).optional();
// Schema for each day of the week
const dayScheduleSchema = joi_1.default.object({
    open: joi_1.default.boolean().required(),
    start: joi_1.default.string().allow(""),
    end: joi_1.default.string().allow(""),
    is_checked: joi_1.default.boolean().default(false)
});
// Schema for actions (closed hours and holidays)
const actionSchema = joi_1.default.object({
    type: joi_1.default.string().allow("").required(),
    label: joi_1.default.string().allow("").required(),
    value: joi_1.default.string().allow("").required(),
    enabled: joi_1.default.boolean().required(),
    personal: joi_1.default.boolean().required(),
    type_label: joi_1.default.string().allow(""),
    value_label: joi_1.default.string().allow("")
});
// Schema for common label/value objects (timezone, country, etc.)
const labelValueSchema = joi_1.default.object({
    label: joi_1.default.string().required().messages({
        "any.required": "Incoming label is required",
        "string.empty": "Incoming label cannot be empty"
    }),
    value: joi_1.default.boolean().required().messages({
        "any.required": "Incoming value is required",
        "string.empty": "Incoming value cannot be empty"
    }),
});
const timezone_code_label_value_schema = joi_1.default.object({
    label: joi_1.default.string().required().messages({
        "any.required": "Timezone label is required",
        "string.empty": "Timezone label cannot be empty"
    }),
    value: joi_1.default.string().required().messages({
        "any.required": "Timezone value is required",
        "string.empty": "Timezone value cannot be empty"
    }),
});
const country_code_label_value_schema = joi_1.default.object({
    label: joi_1.default.string().required().messages({
        "any.required": "Country code label is required",
        "string.empty": "Country code label cannot be empty"
    }),
    value: joi_1.default.string().required().messages({
        "any.required": "Country code value is required",
        "string.empty": "Country code value cannot be empty"
    }),
});
const country_label_value_schema = joi_1.default.object({
    label: joi_1.default.string().required().messages({
        "any.required": "Country label is required",
        "string.empty": "Country label cannot be empty"
    }),
    value: joi_1.default.string().required().messages({
        "any.required": "Country value is required",
        "string.empty": "Country value cannot be empty"
    }),
});
//Setting Json
const settingsSchema = joi_1.default.object({
    operational_hours: joi_1.default.object({
        type: joi_1.default.string().required(),
        value: joi_1.default.object({
            monday: dayScheduleSchema.required(),
            tuesday: dayScheduleSchema.required(),
            wednesday: dayScheduleSchema.required(),
            thursday: dayScheduleSchema.required(),
            friday: dayScheduleSchema.required(),
            saturday: dayScheduleSchema.required(),
            sunday: dayScheduleSchema.required()
        }).required(),
        holidays: joi_1.default.array().items(joi_1.default.any()),
        regional: joi_1.default.object({
            timezone: timezone_code_label_value_schema.required(),
            time_format: joi_1.default.number().valid(12, 24).required(),
            country_code: country_code_label_value_schema.required(),
            country: country_label_value_schema.required()
        }).required(),
        closed_hour_action: actionSchema.required(),
        holidays_action: actionSchema.required()
    }).required(),
    recording: joi_1.default.object({
        on_demand: joi_1.default.object({
            enabled: joi_1.default.boolean().required(),
            recording_on: joi_1.default.string().allow("").messages({ "any.required": "On demand recording on key is required" }),
            recording_Off: joi_1.default.string().allow("").messages({ "any.required": "On demand recording Off key is required" })
        }).required(),
        automatic: joi_1.default.object({
            enabled: joi_1.default.boolean().required(),
            label: joi_1.default.string().allow("").required().messages({ "any.required": "Automatic label key is required" }),
            value: joi_1.default.string().allow("").required().messages({ "any.required": "Automatic value key is required", }),
            recording_on: joi_1.default.string().allow("").messages({ "any.required": "Automatic recording on key is required", })
        }).required()
    }).required(),
    display_number: joi_1.default.object({
        incoming: labelValueSchema.required(),
        masking: joi_1.default.object({
            type: joi_1.default.string().allow("").required().messages({ "any.required": "Masking type key is required" }),
            label: joi_1.default.string().allow("").required().messages({ "any.required": "Masking label key is required" }),
            value: joi_1.default.string().allow("").required().messages({ "any.required": "Masking value key is required", })
        }).required()
    }).required(),
    ai_call_monitoring: joi_1.default.boolean().allow(null, '').optional(),
    transcription: joi_1.default.boolean().allow(null, '').optional(),
    wrapup_time: joi_1.default.number().required(),
    skills: joi_1.default.array().items(joi_1.default.string()).default([]).optional(),
    // Ring Strategy Validation
    ring_strategy: joi_1.default.object({
        value: joi_1.default.string().required(),
        leave_room_if_no_agent: joi_1.default.boolean().required(),
        max_wait_time: joi_1.default.object({
            callers: joi_1.default.number().required(),
            queue_timeout: joi_1.default.number().required(),
            after_max_wait_time: joi_1.default.object({
                type: joi_1.default.string().required(),
                value: joi_1.default.string().required(),
                name: joi_1.default.string().allow('').required(),
                personal: joi_1.default.boolean().required()
            }).required()
        }).required()
    }).required(),
    media: joi_1.default.object({
        welcome: joi_1.default.object({
            enabled: joi_1.default.boolean().required(),
            label: joi_1.default.string().allow("").required().messages({ "any.required": "Media Welcome label key is required" }),
            value: joi_1.default.string().allow("").required().messages({ "any.required": "Media Welcome value key is required", })
        }).required(),
        hold: joi_1.default.object({
            enabled: joi_1.default.boolean().required(),
            label: joi_1.default.string().allow("").required().messages({ "any.required": "Media Hold label key is required" }),
            value: joi_1.default.string().allow("").required().messages({ "any.required": "Media Hold value key is required", })
        }).required(),
        waiting: joi_1.default.object({
            enabled: joi_1.default.boolean().required(),
            label: joi_1.default.string().allow("").required().messages({ "any.required": "Media waiting label key is required" }),
            value: joi_1.default.string().allow("").required().messages({ "any.required": "Media waiting value key is required", })
        }).required(),
        ring_tone: joi_1.default.object({
            enabled: joi_1.default.boolean().required(),
            label: joi_1.default.string().allow("").required().messages({ "any.required": "Media ring tone label key is required" }),
            value: joi_1.default.string().allow("").required().messages({ "any.required": "Media ring tone value key is required", })
        }).required(),
        no_agent_available: joi_1.default.object({
            enabled: joi_1.default.boolean().required(),
            label: joi_1.default.string().allow("").required().messages({ "any.required": "Media no agent available label key is required" }),
            value: joi_1.default.string().allow("").required().messages({ "any.required": "Media no agent available value key is required", })
        }).required(),
        all_agent_busy: joi_1.default.object({
            enabled: joi_1.default.boolean().required(),
            label: joi_1.default.string().allow("").required().messages({ "any.required": "Media all agent busy label key is required" }),
            value: joi_1.default.string().allow("").required().messages({ "any.required": "Media all agent busy value key is required", })
        }).required(),
        /* The message replayed to a caller who is still holding, and how often.
           Optional, because every queue saved before this key existed has no
           delay greeting and must still validate. */
        delay: joi_1.default.object({
            enabled: joi_1.default.boolean(),
            label: joi_1.default.string().allow(""),
            value: joi_1.default.string().allow(""),
            interval_seconds: joi_1.default.number().integer().min(30).max(600)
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
    regional: joi_1.default.object({
        timezone: joi_1.default.any(),
        country_code: joi_1.default.any(),
        country: joi_1.default.any(),
        time_format: joi_1.default.any(),
        override: joi_1.default.boolean(),
    }).unknown(true).optional(),
    /* What the caller hears and is offered while waiting. */
    waiting: joi_1.default.object({
        announce_position: joi_1.default.boolean(),
        announce_wait_time: joi_1.default.boolean(),
        delay_interval_seconds: joi_1.default.number(),
        callback: joi_1.default.object({
            enabled: joi_1.default.boolean(),
            offer_after_callers: joi_1.default.number(),
            offer_after_minutes: joi_1.default.number(),
            key: joi_1.default.string().pattern(/^[0-9*#]$/).allow("", null),
            confirm_number: joi_1.default.boolean(),
            max_attempts: joi_1.default.number(),
            retry_after_minutes: joi_1.default.number(),
            expires_after_hours: joi_1.default.number(),
        }).unknown(true),
    }).unknown(true).optional(),
    /* Wrap-up prompt mode, last-agent routing and the service level target. */
    after_call: joi_1.default.object({
        wrapup_prompt: joi_1.default.string().allow("", null),
        last_agent: joi_1.default.object({
            mode: joi_1.default.string().allow("", null),
            window_hours: joi_1.default.number(),
        }).unknown(true),
        service_level: joi_1.default.object({
            enabled: joi_1.default.boolean(),
            percent: joi_1.default.number(),
            seconds: joi_1.default.number(),
        }).unknown(true),
    }).unknown(true).optional(),
    /* Widening the ring through member tiers after a delay. */
    escalation: joi_1.default.object({
        enabled: joi_1.default.boolean(),
        widen_after_seconds: joi_1.default.number(),
    }).unknown(true).optional(),
    /* Skills this queue asks for. The agent service offers only people rated
       at least min_stars on them (ALL of them, or ANY one), best rated first. */
    routing: joi_1.default.object({
        required_skills: joi_1.default.array().items(joi_1.default.string().trim()).default([]),
        min_stars: joi_1.default.number().integer().min(1).max(5).default(1),
        evaluation: joi_1.default.string().valid("ALL", "ANY").default("ALL"),
        /* One row per category: any one of the row's skills (or all, when
           the row says ALL) at the row's bar, and every row must be met.
           Each row relaxes on its own clock. When this list is present the
           picker uses it and ignores the flat fields above, which the
           website still writes for older pickers. */
        requirements: joi_1.default.array().items(joi_1.default.object({
            category_id: joi_1.default.string().trim().allow("", null),
            category_name: joi_1.default.string().trim().max(50).allow("", null),
            skill_ids: joi_1.default.array().items(joi_1.default.string().trim()).min(1).required(),
            min_stars: joi_1.default.number().integer().min(1).max(5).default(1),
            match: joi_1.default.string().valid("ALL", "ANY").default("ANY"),
            weight: joi_1.default.number().integer().min(1).max(5).default(1),
            relax: joi_1.default.object({
                after_seconds: joi_1.default.number().integer().min(0).max(3600).default(0),
                to: joi_1.default.string().valid("never", "one_star", "drop", "one_star_then_drop", "ladder").default("never"),
            }).unknown(true).default({ after_seconds: 0, to: "never" }),
        }).unknown(true)).max(10).default([]),
        /* best_first: the best fit rings first. fair: the rows only decide
           who qualifies; the ring strategy decides the order. */
        order: joi_1.default.string().valid("best_first", "fair").default("best_first"),
        /* Between queues that share people: a free person goes to the
           higher-priority queue's caller first; same priority, longest wait. */
        priority: joi_1.default.number().integer().min(1).max(10).default(5),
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
const userSchema = joi_1.default.object({
    extension: joi_1.default.string().required(),
    name: joi_1.default.string().allow("").required(),
    email: joi_1.default.string().email().required(),
    profile: joi_1.default.any().allow(null),
    role: joi_1.default.string().required(),
    user_uuid: joi_1.default.string().required(),
    skills: joi_1.default.array().items(joi_1.default.string()).optional(),
    timeout: joi_1.default.number().optional(),
    /* Which ring this person is in when the queue widens (1 rings first), and
       how well they handle this queue's work, 0-100. Both set on the website;
       both were refused here, so a queue save failed the moment either was
       touched. Bounds match MEMBER_TIERS and the rating input there. */
    tier: joi_1.default.number().integer().min(1).max(3).optional(),
    rating: joi_1.default.number().min(0).max(100).optional(),
    /* The routing copy written by SkillRepository (skill ids in `skills`,
       stars and names keyed by id). The website sends the stored roster back
       on every save, so these must be accepted, not refused. */
    skill_stars: joi_1.default.object().unknown(true).optional(),
    skill_names: joi_1.default.object().unknown(true).optional(),
    /* Set by queue/member/state when the person is suspended or removed; a
       website that sends the roster back unchanged must not be refused. */
    suspended_member: joi_1.default.any().optional()
});
exports.memberStateValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    user_uuid: joi_1.default.string().trim().min(1).required(),
    extension: joi_1.default.string().trim().allow("", null).optional(),
    action: joi_1.default.string().valid("suspend", "restore", "remove").required(),
    reason: joi_1.default.string().trim().max(64).allow("", null).optional()
});
exports.createQueueValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    name: joi_1.default.string().empty().required().messages({
        "string.base": "Call Queue name is required.",
        "string.empty": "Call Queue name is required.",
        "any.required": "Call Queue name is required.",
    }),
    extension: joi_1.default.string().empty().required().messages({
        "string.base": "Call Queue extension is required.",
        "string.empty": "Call Queue extension is required.",
        "any.required": "Call Queue extension is required.",
    }),
    description: joi_1.default.string().allow(null, "").min(10).optional().messages({
        "string.base": "Description must be a string.",
        "string.min": "Description must be at least 10 characters long."
    }),
    site: joi_1.default.object().required().messages({
        "object.base": "Site should be of type object",
        "object.empty": "Site can not be empty",
        "any.required": "Site is required",
    }),
    settings: settingsSchema,
    agentDisposition: joi_1.default.array().items(joi_1.default.object({
        _id: joi_1.default.string().regex(/^[0-9a-fA-F]{24}$/).required(),
        disposition: joi_1.default.object({
            name: joi_1.default.string().required(),
        }).required()
    })),
    script: joi_1.default.string().allow(null, ""),
    members: joi_1.default.array()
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
    language: joi_1.default.string().optional(),
    uuid: joi_1.default.string().optional(),
    userDetail: userDetailSchema
});
exports.queueUuIdValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    uuid: joi_1.default.string().empty().required().messages({
        "string.base": 'Call Queue uuid is required',
        'array.empty': 'Call Queue uuid is required',
        'any.required': 'Call Queue uuid is required',
    }),
    userDetail: userDetailSchema
});
exports.publicQueueInfoValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    queue_uuid: joi_1.default.string().empty().required().messages({
        "string.base": 'Call Queue uuid is required',
        'array.empty': 'Call Queue uuid is required',
        'any.required': 'Call Queue uuid is required',
    }),
});
/* The duty routes. A person is named by the uuid the gateway issues (36
   characters, 8-4-4-4-12 hex); a reason id is the website's slug (letters,
   digits, - _ .) or a built-in such as "lunch" / "disconnect-timeout"; the
   reason itself is the 50-character label the chip shows. Anything else is
   refused here, before the repository sees it. */
exports.USER_UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
exports.REASON_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
exports.companyDutySettingsValidation = joi_1.default.object({
    idle_signout_minutes: joi_1.default.number().integer().min(0).max(480).required(),
});
exports.agentDutyValidation = joi_1.default.object({
    action: joi_1.default.string().valid("start", "break", "end", "ready").required(),
    user_uuid: joi_1.default.string().trim().pattern(exports.USER_UUID_PATTERN).allow("", null).messages({
        "string.pattern.base": "user_uuid must be a uuid",
    }),
    reason_id: joi_1.default.string().trim().max(64).pattern(exports.REASON_ID_PATTERN).allow("", null).messages({
        "string.pattern.base": "reason_id may hold letters, digits, dots, dashes and underscores only",
    }),
    reason: joi_1.default.string().trim().max(50).allow("", null),
    userDetail: joi_1.default.object().unknown(true).optional(),
});
exports.agentDutyListValidation = joi_1.default.object({
    user_uuids: joi_1.default.array().items(joi_1.default.string().trim().pattern(exports.USER_UUID_PATTERN).messages({
        "string.pattern.base": "user_uuids must hold uuids",
    })).max(1000).optional(),
    userDetail: joi_1.default.object().unknown(true).optional(),
});
exports.agentStatusValidation = joi_1.default.object({
    queue_uuid: joi_1.default.string().messages({
        "string.base": "Call Queue uuid must be a string",
        "string.empty": "Call Queue uuid cannot be empty",
    }),
    campaign_uuid: joi_1.default.string().messages({
        "string.base": "Campaign uuid must be a string",
        "string.empty": "Campaign uuid cannot be empty",
    }),
    status: joi_1.default.string().required().messages({
        "string.base": "Status must be a string",
        "string.empty": "Status is required",
        "any.required": "Status is required",
    }),
    state: joi_1.default.string().required().messages({
        "string.base": "State must be a string",
        "string.empty": "State is required",
        "any.required": "State is required",
    }),
    /* The browser tab that joined the campaign (its SIP contact identity,
       `sip:<token>@<token>.invalid`); "" clears it on leave. Optional: a
       caller that does not send it leaves the stored value alone. */
    sip_contact: joi_1.default.string().trim().allow("", null).max(200).messages({
        "string.base": "sip_contact must be a string",
        "string.max": "sip_contact is too long",
    }),
    userDetail: userDetailSchema,
})
    .or('queue_uuid', 'campaign_uuid')
    .options({ abortEarly: false })
    .messages({
    "object.missing": "Either Call Queue uuid or Campaign uuid is required",
});
/* The company's queue settings, mirrored from the company_settings section
   `queue` by the gateway. Unknown keys pass through untouched (merge never
   replace: the repository only reads the keys it knows). */
exports.companyQueueSettingsValidation = joi_1.default.object({
    section: joi_1.default.string().trim().allow("", null),
    settings: joi_1.default.object({
        disconnect_grace_seconds: joi_1.default.number().min(0).max(86400).allow(null),
    }).unknown(true).required(),
    userDetail: userDetailSchema,
});

/* Withdrawing an in-queue callback by its id (the picker's own uuid). */
exports.queueCallbackCancelValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    id: joi_1.default.string().trim().min(8).max(64).required(),
});


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/queue.ts?
}