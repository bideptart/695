import Joi from "joi";

export const callList = Joi.object().options({ abortEarly: false }).keys({
    page: Joi.number().allow(null, ""),
    limit: Joi.number().allow(null, ""),
    sort: Joi.object().allow(null, ""),
    search: Joi.string().allow(null, ""),
    filter: Joi.array().items(
        Joi.object({
            key: Joi.string().trim().required().messages({
                "string.base": "Filter key must be a string",
                "string.empty": "Filter key is required",
                "any.required": "Filter key is required",
            }),
            // Allow single value (string/number/boolean) or an array of them
            value: Joi.alternatives().try(
                Joi.string(),
                Joi.number(),
                Joi.boolean(),
                Joi.array().items(Joi.string(), Joi.number(), Joi.boolean())
            ).required().messages({
                "any.required": "Filter value is required",
            }),
        })
    ).required().messages({
        "array.base": "Filter must be an array",
        "any.required": "Filter is required",
    }),
    filter_date: Joi.object().required().unknown(true).keys({
        from: Joi.date().required().messages({
            "date.base": "Filter date 'from' must be a valid date",
            "any.required": "Filter date 'from' is required",
        }),
        to: Joi.date().required().messages({
            "date.base": "Filter date 'to' must be a valid date",
            "any.required": "Filter date 'to' is required",
        }),
    }).messages({
        "object.base": "Filter date must be an object",
        "any.required": "Filter date is required",
    }),
});

export const callRecordingSeen = Joi.object().options({ abortEarly: false }).keys({
    uuid: Joi.string().empty().required().trim(true).messages({
        "string.base": "uuid is required",
        "string.empty": "uuid is required",
        "any.required": "uuid is required",
    })
});

export const callVolume = Joi.object().options({ abortEarly: false }).keys({
    timezone: Joi.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    })
});

export const callQueueList = Joi.object().options({ abortEarly: false }).keys({
    page: Joi.number().allow(null, ""),
    limit: Joi.number().allow(null, ""),
    sort: Joi.object().allow(null, ""),
    filter: Joi.array().allow(null, ""),
    filter_date: Joi.object().allow(null, ""),
    timezone: Joi.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
    queue_uuids: Joi.array().empty().required().messages({
        "array.base": "Queue UUID is required",
        "array.empty": "Queue UUID is required",
        "any.required": "Queue UUID is required",
    }),
    /* Each queue's own answering target, keyed by queue uuid, in seconds.
       default-api works these out from every queue's `after_call.service_level`
       and sends only the queues that have one switched on; anything absent keeps
       the platform default of 20 seconds (CallListRepository).

       This key was missing, and Joi rejects what it does not know about, so the
       whole queue report failed with `"service_levels" is not allowed` - the
       sender and the reader both shipped, the schema between them did not.

       The bounds mirror the sender exactly, which clamps with
       `Math.min(600, Math.round(seconds))` and omits anything not above zero. */
    service_levels: Joi.object()
        .pattern(Joi.string(), Joi.number().integer().min(1).max(600))
        .allow(null)
        .optional(),
    // Per-queue short-abandon floor in seconds (default-api clamps to 0-60).
    short_abandons: Joi.object()
        .pattern(Joi.string(), Joi.number().integer().min(0).max(60))
        .allow(null)
        .optional(),
});

export const callQueue = Joi.object().options({ abortEarly: false }).keys({
    page: Joi.number().allow(null, ""),
    limit: Joi.number().allow(null, ""),
    sort: Joi.object().allow(null, ""),
    filter: Joi.array().allow(null, ""),
    filter_date: Joi.object().allow(null, ""),
    timezone: Joi.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
    queue_uuid: Joi.string().empty().required().trim(true).messages({
        "string.base": "Queue UUID is required",
        "string.empty": "Queue UUID is required",
        "any.required": "Queue UUID is required",
    })
});

export const inboundCalls = Joi.object().options({ abortEarly: false }).keys({
    page: Joi.number().allow(null, ""),
    limit: Joi.number().allow(null, ""),
    sort: Joi.object().allow(null, ""),
    filter: Joi.array().items(
        Joi.object({
            key: Joi.string().trim().required().messages({
                "string.base": "Filter key must be a string",
                "string.empty": "Filter key is required",
                "any.required": "Filter key is required",
            }),
            value: Joi.alternatives().try(
                Joi.string(),
                Joi.number(),
                Joi.boolean(),
                Joi.array().items(Joi.string(), Joi.number(), Joi.boolean())
            ).required().messages({
                "any.required": "Filter value is required",
            }),
        })
    ).required().messages({
        "array.base": "Filter must be an array",
        "any.required": "Filter is required",
    }),
    filter_date: Joi.object().required().unknown(true).keys({
        from: Joi.date().required().messages({
            "date.base": "Filter date 'from' must be a valid date",
            "any.required": "Filter date 'from' is required",
        }),
        to: Joi.date().required().messages({
            "date.base": "Filter date 'to' must be a valid date",
            "any.required": "Filter date 'to' is required",
        }),
    }).messages({
        "object.base": "Filter date must be an object",
        "any.required": "Filter date is required",
    }),
    timezone: Joi.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
});

export const reportAgents = Joi.object().options({ abortEarly: false }).keys({
    page: Joi.number().allow(null, ""),
    limit: Joi.number().allow(null, ""),
    sort: Joi.object().allow(null, ""),
    filter: Joi.array().items(
        Joi.object({
            key: Joi.string().trim().required().messages({
                "string.base": "Filter key must be a string",
                "string.empty": "Filter key is required",
                "any.required": "Filter key is required",
            }),
            value: Joi.alternatives().try(
                Joi.string(),
                Joi.number(),
                Joi.boolean(),
                Joi.array().items(Joi.string(), Joi.number(), Joi.boolean())
            ).required().messages({
                "any.required": "Filter value is required",
            }),
        })
    ).messages({
        "array.base": "Filter must be an array",
    }),
    filter_date: Joi.object().required().unknown(true).keys({
        from: Joi.date().required().messages({
            "date.base": "Filter date 'from' must be a valid date",
            "any.required": "Filter date 'from' is required",
        }),
        to: Joi.date().required().messages({
            "date.base": "Filter date 'to' must be a valid date",
            "any.required": "Filter date 'to' is required",
        }),
    }).messages({
        "object.base": "Filter date must be an object",
        "any.required": "Filter date is required",
    }),
    timezone: Joi.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
    extensions: Joi.array().items(Joi.string()).empty().required().messages({
        "array.base": "Extensions is required",
        "array.empty": "Extensions is required",
        "any.required": "Extensions is required",
    }),
});

export const callGraph = Joi.object().options({ abortEarly: false }).keys({
    timezone: Joi.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    })
    // timezone: Joi.string().allow(null, ""),
})

export const callScreenshotLog = Joi.object().options({ abortEarly: false }).keys({
    user_uuid: Joi.string().empty().required().trim(true).messages({
        "string.base": "User UUID is required",
        "string.empty": "User UUID is required",
        "any.required": "User UUID is required",
    }),
    sipcall_id: Joi.string().empty().required().trim(true).messages({
        "string.base": "Sipcall ID is required",
        "string.empty": "Sipcall ID is required",
        "any.required": "Sipcall ID is required",
    }),
    media_url: Joi.string().uri().empty().required().trim(true).messages({
        "string.base": "Media URL must be a string",
        "string.empty": "Media URL is required",
        "any.required": "Media URL is required",
        "string.uri": "Media URL must be a valid URL"
    }),
    reason: Joi.string().empty().required().trim(true).messages({
        "string.base": "Reason is required",
        "string.empty": "Reason is required",
        "any.required": "Reason is required",
    }),
    extension: Joi.string().allow(null, ""),
    user_data: Joi.any().allow(null, ""),
});

export const contactSearchNotes = Joi.object().options({ abortEarly: false }).keys({
    page: Joi.number().allow(null, ""),
    limit: Joi.number().allow(null, ""),
    sort: Joi.object().allow(null, ""),
    filter: Joi.array().allow(null, ""),
    filter_date: Joi.object().allow(null, ""),
    phone_number: Joi.string().empty().required().trim(true).messages({
        "string.base": "Phone number is required",
        "string.empty": "Phone number is required",
        "any.required": "Phone number is required",
    })
});

export const contactActivityNoteSave = Joi.object().options({ abortEarly: false }).keys({
    sipcall_id: Joi.string().empty().required().trim(true).messages({
        "string.base": "SIP Call ID is required",
        "string.empty": "SIP Call ID is required",
        "any.required": "SIP Call ID is required",
    }),
    note: Joi.object().empty().required().messages({
        "object.base": "Note is required",
        "object.empty": "Note is required",
        "any.required": "Note is required",
    }),
    lead_id: Joi.string().allow(null, "").trim(true)
});
// Service level by interval; the planner validates the fields itself.
export const callQueueSeries = Joi.object().options({ abortEarly: false }).unknown(true).keys({
    granularity: Joi.string().valid("hour", "day").optional(),
    timezone: Joi.string().required(),
    filter_date: Joi.object().required().unknown(true),
    queue_uuids: Joi.array().optional(),
});
