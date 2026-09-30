"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.callQueueSeries = exports.contactActivityNoteSave = exports.contactSearchNotes = exports.callScreenshotLog = exports.callGraph = exports.reportAgents = exports.inboundCalls = exports.callQueue = exports.callQueueList = exports.callVolume = exports.callRecordingSeen = exports.callList = void 0;
const joi_1 = __importDefault(require("joi"));
exports.callList = joi_1.default.object().options({ abortEarly: false }).keys({
    page: joi_1.default.number().allow(null, ""),
    limit: joi_1.default.number().allow(null, ""),
    sort: joi_1.default.object().allow(null, ""),
    search: joi_1.default.string().allow(null, ""),
    filter: joi_1.default.array().items(joi_1.default.object({
        key: joi_1.default.string().trim().required().messages({
            "string.base": "Filter key must be a string",
            "string.empty": "Filter key is required",
            "any.required": "Filter key is required",
        }),
        // Allow single value (string/number/boolean) or an array of them
        value: joi_1.default.alternatives().try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean(), joi_1.default.array().items(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean())).required().messages({
            "any.required": "Filter value is required",
        }),
    })).required().messages({
        "array.base": "Filter must be an array",
        "any.required": "Filter is required",
    }),
    filter_date: joi_1.default.object().required().unknown(true).keys({
        from: joi_1.default.date().required().messages({
            "date.base": "Filter date 'from' must be a valid date",
            "any.required": "Filter date 'from' is required",
        }),
        to: joi_1.default.date().required().messages({
            "date.base": "Filter date 'to' must be a valid date",
            "any.required": "Filter date 'to' is required",
        }),
    }).messages({
        "object.base": "Filter date must be an object",
        "any.required": "Filter date is required",
    }),
});
exports.callRecordingSeen = joi_1.default.object().options({ abortEarly: false }).keys({
    uuid: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "uuid is required",
        "string.empty": "uuid is required",
        "any.required": "uuid is required",
    })
});
exports.callVolume = joi_1.default.object().options({ abortEarly: false }).keys({
    timezone: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    })
});
exports.callQueueList = joi_1.default.object().options({ abortEarly: false }).keys({
    page: joi_1.default.number().allow(null, ""),
    limit: joi_1.default.number().allow(null, ""),
    sort: joi_1.default.object().allow(null, ""),
    filter: joi_1.default.array().allow(null, ""),
    filter_date: joi_1.default.object().allow(null, ""),
    timezone: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
    queue_uuids: joi_1.default.array().empty().required().messages({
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
    service_levels: joi_1.default.object()
        .pattern(joi_1.default.string(), joi_1.default.number().integer().min(1).max(600))
        .allow(null)
        .optional(),
    // Per-queue short-abandon floor in seconds (default-api clamps to 0-60).
    short_abandons: joi_1.default.object()
        .pattern(joi_1.default.string(), joi_1.default.number().integer().min(0).max(60))
        .allow(null)
        .optional(),
});
exports.callQueue = joi_1.default.object().options({ abortEarly: false }).keys({
    page: joi_1.default.number().allow(null, ""),
    limit: joi_1.default.number().allow(null, ""),
    sort: joi_1.default.object().allow(null, ""),
    filter: joi_1.default.array().allow(null, ""),
    filter_date: joi_1.default.object().allow(null, ""),
    timezone: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
    queue_uuid: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Queue UUID is required",
        "string.empty": "Queue UUID is required",
        "any.required": "Queue UUID is required",
    })
});
exports.inboundCalls = joi_1.default.object().options({ abortEarly: false }).keys({
    page: joi_1.default.number().allow(null, ""),
    limit: joi_1.default.number().allow(null, ""),
    sort: joi_1.default.object().allow(null, ""),
    filter: joi_1.default.array().items(joi_1.default.object({
        key: joi_1.default.string().trim().required().messages({
            "string.base": "Filter key must be a string",
            "string.empty": "Filter key is required",
            "any.required": "Filter key is required",
        }),
        value: joi_1.default.alternatives().try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean(), joi_1.default.array().items(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean())).required().messages({
            "any.required": "Filter value is required",
        }),
    })).required().messages({
        "array.base": "Filter must be an array",
        "any.required": "Filter is required",
    }),
    filter_date: joi_1.default.object().required().unknown(true).keys({
        from: joi_1.default.date().required().messages({
            "date.base": "Filter date 'from' must be a valid date",
            "any.required": "Filter date 'from' is required",
        }),
        to: joi_1.default.date().required().messages({
            "date.base": "Filter date 'to' must be a valid date",
            "any.required": "Filter date 'to' is required",
        }),
    }).messages({
        "object.base": "Filter date must be an object",
        "any.required": "Filter date is required",
    }),
    timezone: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
});
exports.reportAgents = joi_1.default.object().options({ abortEarly: false }).keys({
    page: joi_1.default.number().allow(null, ""),
    limit: joi_1.default.number().allow(null, ""),
    sort: joi_1.default.object().allow(null, ""),
    filter: joi_1.default.array().items(joi_1.default.object({
        key: joi_1.default.string().trim().required().messages({
            "string.base": "Filter key must be a string",
            "string.empty": "Filter key is required",
            "any.required": "Filter key is required",
        }),
        value: joi_1.default.alternatives().try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean(), joi_1.default.array().items(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean())).required().messages({
            "any.required": "Filter value is required",
        }),
    })).messages({
        "array.base": "Filter must be an array",
    }),
    filter_date: joi_1.default.object().required().unknown(true).keys({
        from: joi_1.default.date().required().messages({
            "date.base": "Filter date 'from' must be a valid date",
            "any.required": "Filter date 'from' is required",
        }),
        to: joi_1.default.date().required().messages({
            "date.base": "Filter date 'to' must be a valid date",
            "any.required": "Filter date 'to' is required",
        }),
    }).messages({
        "object.base": "Filter date must be an object",
        "any.required": "Filter date is required",
    }),
    timezone: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    }),
    extensions: joi_1.default.array().items(joi_1.default.string()).empty().required().messages({
        "array.base": "Extensions is required",
        "array.empty": "Extensions is required",
        "any.required": "Extensions is required",
    }),
});
exports.callGraph = joi_1.default.object().options({ abortEarly: false }).keys({
    timezone: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Timezone is required",
        "string.empty": "Timezone is required",
        "any.required": "Timezone is required",
    })
    // timezone: Joi.string().allow(null, ""),
});
exports.callScreenshotLog = joi_1.default.object().options({ abortEarly: false }).keys({
    user_uuid: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "User UUID is required",
        "string.empty": "User UUID is required",
        "any.required": "User UUID is required",
    }),
    sipcall_id: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Sipcall ID is required",
        "string.empty": "Sipcall ID is required",
        "any.required": "Sipcall ID is required",
    }),
    media_url: joi_1.default.string().uri().empty().required().trim(true).messages({
        "string.base": "Media URL must be a string",
        "string.empty": "Media URL is required",
        "any.required": "Media URL is required",
        "string.uri": "Media URL must be a valid URL"
    }),
    reason: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Reason is required",
        "string.empty": "Reason is required",
        "any.required": "Reason is required",
    }),
    extension: joi_1.default.string().allow(null, ""),
    user_data: joi_1.default.any().allow(null, ""),
});
exports.contactSearchNotes = joi_1.default.object().options({ abortEarly: false }).keys({
    page: joi_1.default.number().allow(null, ""),
    limit: joi_1.default.number().allow(null, ""),
    sort: joi_1.default.object().allow(null, ""),
    filter: joi_1.default.array().allow(null, ""),
    filter_date: joi_1.default.object().allow(null, ""),
    phone_number: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Phone number is required",
        "string.empty": "Phone number is required",
        "any.required": "Phone number is required",
    })
});
exports.contactActivityNoteSave = joi_1.default.object().options({ abortEarly: false }).keys({
    sipcall_id: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "SIP Call ID is required",
        "string.empty": "SIP Call ID is required",
        "any.required": "SIP Call ID is required",
    }),
    note: joi_1.default.object().empty().required().messages({
        "object.base": "Note is required",
        "object.empty": "Note is required",
        "any.required": "Note is required",
    }),
    lead_id: joi_1.default.string().allow(null, "").trim(true)
});
// Service level by interval; the planner validates the fields itself.
exports.callQueueSeries = joi_1.default.object().options({ abortEarly: false }).unknown(true).keys({
    granularity: joi_1.default.string().valid("hour", "day").optional(),
    timezone: joi_1.default.string().required(),
    filter_date: joi_1.default.object().required().unknown(true),
    queue_uuids: joi_1.default.array().optional(),
});
//# sourceMappingURL=Calls.js.map