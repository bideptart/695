"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.aiAttachedListValidation = exports.aiSettingValidation = exports.aiVoicePreviewValidation = exports.aiSessionListValidation = exports.updateAgentValidation = exports.createAgentValidation = exports.addContentValidation = exports.addUrlValidation = exports.aiChatAgentUpdateValidation = exports.aiChatAgentCreateValidation = exports.aiReceptionistUpdateValidation = exports.aiReceptionistCreateValidation = exports.knowledgeBaseReviewJobCleanupValidation = exports.knowledgeBaseReviewJobStatusValidation = exports.knowledgeBaseReviewJobValidation = exports.generateKnowledgeBaseFaqValidation = exports.summarizeKnowledgeBaseValidation = exports.aiChatAgentAnalyticsValidation = exports.aiReceptionistAnalyticsValidation = exports.aiTransferCallValidation = exports.aiAgentStatusValidation = exports.aiAgentTypeValidation = void 0;
const joi_1 = __importDefault(require("joi"));
exports.aiAgentTypeValidation = joi_1.default.object({
    type: joi_1.default.string().valid('voice', 'chat').required().messages({
        'any.required': 'Type is required.',
        'string.base': 'Type must be a string.',
        'any.only': 'Type must be either voice or chat.'
    })
});
exports.aiAgentStatusValidation = joi_1.default.object({
    agentType: joi_1.default.string().valid("voice", "chat").required().messages({
        "string.base": "Agent type must be a string.",
        "any.only": "Agent type must be either voice or chat.",
        "any.required": "Agent type is required.",
    }),
    agentId: joi_1.default.string().trim().required().messages({
        "string.base": "Agent ID must be a string.",
        "string.empty": "Agent ID is required.",
        "any.required": "Agent ID is required.",
    }),
    status: joi_1.default.string().valid("active", "inactive").required().messages({
        "string.base": "Status must be a string.",
        "any.only": "Status must be either active or inactive.",
        "any.required": "Status is required.",
    }),
});
exports.aiTransferCallValidation = joi_1.default.object({
    uuid: joi_1.default.string().trim().required().messages({
        "string.base": "UUID must be a string.",
        "string.empty": "UUID is required.",
        "any.required": "UUID is required.",
    }),
    type: joi_1.default.string().trim().required().messages({
        "string.base": "Type must be a string.",
        "string.empty": "Type is required.",
        "any.required": "Type is required.",
    }),
    value: joi_1.default.string().trim().required().messages({
        "string.base": "Value must be a string.",
        "string.empty": "Value is required.",
        "any.required": "Value is required.",
    }),
}).unknown(true);
const analyticsDate = (label) => joi_1.default.string()
    .trim()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required()
    .messages({
    "string.base": `${label} must be a string.`,
    "string.empty": `${label} is required.`,
    "string.pattern.base": `${label} must be in YYYY-MM-DD format.`,
    "any.required": `${label} is required.`,
});
exports.aiReceptionistAnalyticsValidation = joi_1.default.object({
    startDate: analyticsDate("Start date"),
    endDate: analyticsDate("End date"),
}).unknown(true);
exports.aiChatAgentAnalyticsValidation = joi_1.default.object({
    startDate: analyticsDate("Start date"),
    endDate: analyticsDate("End date"),
}).unknown(true);
const optionalStringArray = (label, validateUrl = false) => joi_1.default.array()
    .items((validateUrl
    ? joi_1.default.string()
        .trim()
        .uri({ scheme: [/https?/] })
        .messages({
        "string.base": `${label} must contain valid URLs.`,
        "string.empty": `${label} must contain valid URLs.`,
        "string.uri": `${label} must contain valid URLs.`,
    })
    : joi_1.default.string()
        .trim()
        .messages({
        "string.base": `${label} must contain strings.`,
        "string.empty": `${label} must contain valid values.`,
    })))
    .optional()
    .messages({
    "array.base": `${label} must be an array.`,
});
exports.summarizeKnowledgeBaseValidation = joi_1.default.object({
    crawl_url: optionalStringArray("Crawl URL", true),
    url: optionalStringArray("URL", true),
    text: optionalStringArray("Text"),
    pdf: optionalStringArray("PDF"),
})
    .custom((value, helpers) => {
    const hasArrayValue = (input) => Array.isArray(input) &&
        input.some((item) => String(item !== null && item !== void 0 ? item : "").trim().length > 0);
    if (hasArrayValue(value === null || value === void 0 ? void 0 : value.crawl_url) ||
        hasArrayValue(value === null || value === void 0 ? void 0 : value.url) ||
        hasArrayValue(value === null || value === void 0 ? void 0 : value.text) ||
        hasArrayValue(value === null || value === void 0 ? void 0 : value.pdf)) {
        return value;
    }
    return helpers.error("any.invalid");
})
    .messages({
    "any.invalid": "At least one of crawl_url, url, text, or pdf must have a valid value.",
});
exports.generateKnowledgeBaseFaqValidation = joi_1.default.object({
    crawl_url: optionalStringArray("Crawl URL", true),
    url: optionalStringArray("URL", true),
    text: optionalStringArray("Text"),
})
    .custom((value, helpers) => {
    const hasArrayValue = (input) => Array.isArray(input) &&
        input.some((item) => String(item !== null && item !== void 0 ? item : "").trim().length > 0);
    if (hasArrayValue(value === null || value === void 0 ? void 0 : value.crawl_url) ||
        hasArrayValue(value === null || value === void 0 ? void 0 : value.url) ||
        hasArrayValue(value === null || value === void 0 ? void 0 : value.text)) {
        return value;
    }
    return helpers.error("any.invalid");
})
    .messages({
    "any.invalid": "At least one of crawl_url, url, or text must have a valid value.",
});
exports.knowledgeBaseReviewJobValidation = exports.summarizeKnowledgeBaseValidation.keys({
    reviewSessionId: joi_1.default.string().trim().max(128).optional(),
});
exports.knowledgeBaseReviewJobStatusValidation = joi_1.default.object({
    jobId: joi_1.default.string().trim().required().messages({
        "string.base": "Job id must be a string.",
        "string.empty": "Job id is required.",
        "any.required": "Job id is required.",
    }),
});
exports.knowledgeBaseReviewJobCleanupValidation = joi_1.default.object({
    jobIds: joi_1.default.array().items(joi_1.default.string().trim()).optional().messages({
        "array.base": "Job ids must be an array.",
    }),
});
const detailsToCollectValidation = joi_1.default.object({
    name: joi_1.default.string().valid("mandatory", "optional"),
    dob: joi_1.default.string().valid("mandatory", "optional"),
    phone: joi_1.default.string().valid("mandatory", "optional"),
    email: joi_1.default.string().valid("mandatory", "optional"),
    address: joi_1.default.string().valid("mandatory", "optional"),
}).messages({
    "object.base": "Details to collect must be an object.",
    "any.only": "Each detail must be either mandatory or optional.",
});
const agentNameValidation = (label) => joi_1.default.string()
    .trim()
    .max(70)
    .pattern(/^[A-Za-z0-9 ]+$/)
    .messages({
    "string.base": `${label} must be a string.`,
    "string.empty": `${label} is required.`,
    "string.max": `${label} must be 70 characters or fewer.`,
    "string.pattern.base": `${label} can only include letters, numbers, and spaces.`,
    "any.required": `${label} is required.`,
});
const agentForwardCallActionsValidation = joi_1.default.object({
    temperature: joi_1.default.string().valid("low", "medium", "high").required().messages({
        "any.only": "Temperature must be one of: low, medium, or high.",
        "any.required": "Temperature is required.",
    }),
    data_agent: joi_1.default.object({
        details_to_collect: detailsToCollectValidation,
    }).allow(null).unknown(true),
}).unknown(true);
const isForwardActionFlagEnabled = (value) => {
    if (typeof value === "boolean")
        return value;
    if (typeof value === "number")
        return value !== 0;
    if (value === undefined)
        return true;
    if (value === null)
        return false;
    return ["true", "1", "yes", "y", "on", "enabled"].includes(String(value).trim().toLowerCase());
};
const hasForwardActionValue = (value) => {
    if (typeof value === "string")
        return value.trim().length > 0;
    if (!value || typeof value !== "object")
        return false;
    const data = value;
    return Boolean(String(data.value || data.id || data.uuid || data.manager_id || "").trim());
};
const chatForwardCallActionsValidation = agentForwardCallActionsValidation.keys({
    manager: joi_1.default.any().optional().allow(null, ""),
    call_handling: joi_1.default.object({
        business_hours: joi_1.default.object({
            value: joi_1.default.any().optional().allow(null, ""),
        }).unknown(true).optional(),
    }).unknown(true).optional(),
})
    .unknown(true)
    .custom((value, helpers) => {
    var _a, _b, _c, _d, _e, _f, _g;
    const handoffEnabled = isForwardActionFlagEnabled((_b = (_a = value === null || value === void 0 ? void 0 : value.enableHumanHandoff) !== null && _a !== void 0 ? _a : value === null || value === void 0 ? void 0 : value.enable_human_handoff) !== null && _b !== void 0 ? _b : (_c = value === null || value === void 0 ? void 0 : value.handoff) === null || _c === void 0 ? void 0 : _c.enabled);
    const callbackEnabled = isForwardActionFlagEnabled((_e = (_d = value === null || value === void 0 ? void 0 : value.enableCallbackScheduling) !== null && _d !== void 0 ? _d : value === null || value === void 0 ? void 0 : value.enable_callback_scheduling) !== null && _e !== void 0 ? _e : false);
    if (handoffEnabled &&
        !hasForwardActionValue((_g = (_f = value === null || value === void 0 ? void 0 : value.call_handling) === null || _f === void 0 ? void 0 : _f.business_hours) === null || _g === void 0 ? void 0 : _g.value)) {
        return helpers.error("any.invalid");
    }
    if ((handoffEnabled || callbackEnabled) && !hasForwardActionValue(value === null || value === void 0 ? void 0 : value.manager)) {
        return helpers.error("any.invalid");
    }
    return value;
})
    .messages({
    "any.invalid": "Chat queue is required when human handoff is enabled, and manager is required when handoff or callback is enabled.",
});
const agentString = (label) => joi_1.default.string().trim().messages({
    "string.base": `${label} must be a string.`,
    "string.empty": `${label} is required.`,
    "any.required": `${label} is required.`,
});
const commonAgentFields = {
    agentName: agentString("Agent name"),
    agentType: agentString("Agent type"),
    company: joi_1.default.string().allow("", null).optional().default(null),
    role: joi_1.default.string().allow("", null).optional().default(null),
    description: joi_1.default.string().allow("", null).optional().default(null),
    status: joi_1.default.string().valid("active", "inactive").optional().messages({
        "string.base": "Status must be a string.",
        "any.only": "Status must be either active or inactive.",
    }),
    firstMessage: agentString("First message"),
    systemPrompt: joi_1.default.string().allow("", null),
    language: agentString("Language"),
    timezone: joi_1.default.string().allow(null, ""),
    callbackBusinessTimezone: joi_1.default.string().allow(null, ""),
    agentVoice: agentString("Agent voice"),
    agentVoiceGender: joi_1.default.string().valid("female", "male", "neutral", "").allow(null, ""),
    forward_call_actions: agentForwardCallActionsValidation,
    socketId: joi_1.default.string().allow(null, ""),
    text_uuid: joi_1.default.array().optional().empty(true),
    url_uuid: joi_1.default.array().optional().empty(true),
    pdf_uuid: joi_1.default.array().optional().empty(true),
    site_uuid: joi_1.default.string().trim().allow(null, ""),
};
const chatAgentFields = {
    agentName: agentNameValidation("Agent name"),
    agentAudioRecording: joi_1.default.alternatives().try(joi_1.default.boolean(), joi_1.default.string().allow(null, "")),
    agentTranscript: joi_1.default.alternatives().try(joi_1.default.boolean(), joi_1.default.string().allow(null, "")),
    idleReminder: joi_1.default.alternatives().try(joi_1.default.number().integer().min(1), joi_1.default.string().allow(null, "")),
    ingestionIds: joi_1.default.array()
        .items(joi_1.default.string()
        .uuid({ version: "uuidv4" })
        .allow(null, ""))
        .allow(null)
        .messages({
        "array.base": "ingestionIds must be an array.",
        "string.guid": "Each ingestionId must be a valid UUID.",
    }),
    domain: joi_1.default.string().allow(null, ""),
    useMessageExactly: joi_1.default.boolean().default(false),
    additionalSystemPrompt: joi_1.default.string().allow(null, ""),
    widgetHeaderColor: joi_1.default.string().allow(null, ""),
    widgetBubbleBackground: joi_1.default.string().allow(null, ""),
    widgetBubbleTextColor: joi_1.default.string().allow(null, ""),
    widgetIconColor: joi_1.default.string().allow(null, ""),
    widgetSendButtonColor: joi_1.default.string().allow(null, ""),
    widgetLoaderColor: joi_1.default.string().allow(null, ""),
};
const receptionistAgentValidation = joi_1.default.object(commonAgentFields).unknown(true);
const chatAgentValidation = joi_1.default.object(Object.assign(Object.assign(Object.assign({}, commonAgentFields), chatAgentFields), { forward_call_actions: chatForwardCallActionsValidation })).unknown(true);
const agentIdValidation = {
    agentId: agentString("AgentId"),
};
const createRequiredFields = [
    "agentName",
    "agentType",
    "firstMessage",
    "language",
    "agentVoice",
    "forward_call_actions",
];
const requireFields = (schema, fields) => schema.fork(fields, (field) => field.required());
exports.aiReceptionistCreateValidation = requireFields(receptionistAgentValidation, createRequiredFields).unknown(true);
exports.aiReceptionistUpdateValidation = requireFields(receptionistAgentValidation.append(agentIdValidation), ["agentId", "agentType", "firstMessage"]).unknown(true);
exports.aiChatAgentCreateValidation = requireFields(chatAgentValidation, createRequiredFields).unknown(true);
exports.aiChatAgentUpdateValidation = requireFields(chatAgentValidation.append(agentIdValidation), ["agentId"]).unknown(true);
exports.addUrlValidation = joi_1.default.object().options({ abortEarly: false, }).keys({
    name: joi_1.default.string().empty().required().messages({
        "string.base": "Name is a required field.",
        "string.empty": "Name is a required field.",
        "any.required": "Name is a required field.",
    }),
    scope: joi_1.default.string().empty().required().messages({
        "string.base": "Scope  is a required field.",
        "string.empty": "Scope  is a required field.",
        "any.required": "Scope  is a required field.",
    }),
    // agentId: Joi.string().empty().required().messages({
    //   "string.base": "AgentId is a required field.",
    //   "string.empty": "AgentId is a required field.",
    //   "any.required": "AgentId is a required field.",
    // }),
    token: joi_1.default.string().allow(null, ""),
    url: joi_1.default.string()
        .trim()
        .pattern(/^(https?:\/\/)?([\w-]+(\.[\w-]+)+)(\/[^\s]*)?$/)
        .allow(null, "")
        .messages({
        "string.base": "URL must be a string.",
        "string.empty": "URL is a required field.",
        "any.required": "URL is a required field.",
        "string.pattern.base": "Please enter a valid URL.",
    }),
    urls: joi_1.default.array()
        .items(joi_1.default.string()
        .trim()
        .pattern(/^(https?:\/\/)?([\w-]+(\.[\w-]+)+)(\/[^\s]*)?$/))
        .min(1),
    socketId: joi_1.default.string().allow(null, ""),
}).or("url", "urls");
exports.addContentValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    name: joi_1.default.string().empty().required().messages({
        "string.base": "Name is a required field.",
        "string.empty": "Name is a required field.",
        "any.required": "Name is a required field.",
    }),
    scope: joi_1.default.string().empty().required().messages({
        "string.base": "Scope  is a required field.",
        "string.empty": "Scope  is a required field.",
        "any.required": "Scope  is a required field.",
    }),
    // agentId: Joi.string().empty().required().messages({
    //   "string.base": "AgentId is a required field.",
    //   "string.empty": "AgentId is a required field.",
    //   "any.required": "AgentId is a required field.",
    // }),
    text: joi_1.default.string().empty().required().messages({
        "string.base": "Text is a required field.",
        "string.empty": "Text is a required field.",
        "any.required": "Text is a required field.",
    }),
    metadata: joi_1.default.object().optional(),
    token: joi_1.default.string().allow(null, ""),
    socketId: joi_1.default.string().allow(null, ""),
    ingestionId: joi_1.default.string().allow(null, ""),
});
exports.createAgentValidation = joi_1.default.object({
    agentName: joi_1.default.string().trim().empty().required().messages({
        "string.base": "Agent name must be a string.",
        "string.empty": "Agent name is required.",
        "any.required": "Agent name is required.",
    }),
    agentType: joi_1.default.string()
        // .valid("data", "voice", "chat", "ai", 'retail-e-commerce-chat', "finance-banking-chat", "legal-services-chat", "real-estate-chat", "legal-services-chat", "customer-support-chat")
        .required()
        .messages({
        "string.base": "Agent type must be a string.",
        "any.only": "Agent type must be one of: data, voice, chat, ai, finance-banking-chat,real-estate-chat,legal-services-chat,customer-support-chat.",
        "any.required": "Agent type is required.",
    }),
    firstMessage: joi_1.default.string().empty().trim().required().messages({
        "string.base": "First message is required.",
        "string.empty": "First message is required.",
        "any.required": "First message is required.",
    }),
    systemPrompt: joi_1.default.string().allow(null, ""),
    widgetHeaderColor: joi_1.default.string().allow(null, ""),
    widgetBubbleBackground: joi_1.default.string().allow(null, ""),
    widgetBubbleTextColor: joi_1.default.string().allow(null, ""),
    widgetIconColor: joi_1.default.string().allow(null, ""),
    widgetSendButtonColor: joi_1.default.string().allow(null, ""),
    widgetLoaderColor: joi_1.default.string().allow(null, ""),
    // systemPrompt: Joi.string().trim().empty().required().messages({
    //   "string.base": "System prompt is required.",
    //   "string.empty": "System prompt is required.",
    //   "any.required": "System prompt is required.",
    // }),
    language: joi_1.default.string().trim().empty().required().messages({
        "string.base": "Language is required.",
        "string.empty": "Language is required.",
        "any.required": "Language is required.",
    }),
    timezone: joi_1.default.string().allow(null, ""),
    useMessageExactly: joi_1.default.boolean().default(false),
    additionalSystemPrompt: joi_1.default.string().allow(null, ""),
    // timezone: Joi.string().trim().empty().required().messages({
    //   "string.base": "Timezone is required.",
    //   "string.empty": "Timezone is required.",
    //   "any.required": "Timezone is required.",
    // }),
    agentVoice: joi_1.default.string().trim().empty().required().messages({
        "string.empty": "Agent voice is required.",
    }),
    temperature: joi_1.default.string().valid("low", "medium", "high").required().messages({
        "any.only": "Temperature must be one of: low, medium, or high.",
        "any.required": "Temperature is required.",
    }),
    max_duration: joi_1.default.string().required().messages({
        "string.base": "Max duration is required..",
        "any.required": "Max duration is required.",
    }),
    detailsToCollect: joi_1.default.array()
        .items(joi_1.default.string().valid("name", "dob", "phone", "email", "address"))
        .min(0)
        .required()
        .messages({
        "array.base": "Details to collect must be an array.",
        "array.includes": "Invalid value in detailsToCollect.",
        "array.min": "At least one detail must be selected to collect.",
        "any.required": "Details to collect are required.",
    }),
    agentAudioRecording: joi_1.default.boolean().required().messages({
        "boolean.base": "Agent audio recording must be true or false.",
        "any.required": "Agent audio recording is required.",
    }),
    agentTranscript: joi_1.default.boolean().required().messages({
        "boolean.base": "Agent transcript must be true or false.",
        "any.required": "Agent transcript is required.",
    }),
    idleReminder: joi_1.default.number().integer().min(1).required().messages({
        "number.base": "Idle reminder must be a number.",
        "any.required": "Idle reminder is required.",
        "number.min": "Idle reminder must be greater than 0.",
    }),
    // ingestionIds: Joi.array()
    //   .items(Joi.string().uuid({ version: "uuidv4" }))
    //   .messages({
    //     "array.base": "ingestionIds must be an array.",
    //     "string.guid": "Each ingestionId must be a valid UUID.",
    //   })
    //   .optional(),
    ingestionIds: joi_1.default.array()
        .items(joi_1.default.string()
        .uuid({ version: "uuidv4" })
        .allow(null, ""))
        .allow(null)
        .messages({
        "array.base": "ingestionIds must be an array.",
        "string.guid": "Each ingestionId must be a valid UUID.",
    })
        .optional(),
    // ingestionIds: Joi.array()
    //   .items(Joi.string().uuid({ version: "uuidv4" }))
    //   .min(1)
    //   .required()
    //   .messages({
    //     "array.base": "ingestionIds must be an array.",
    //     "string.guid": "Each ingestionId must be a valid UUID.",
    //     "array.min": "At least one ingestionId must be provided.",
    //     "any.required": "ingestionIds are required.",
    //   }),
    // domain: Joi.string()
    //   .pattern(
    //     /^(?!:\/\/)([a-zA-Z0-9-_]+\.)+[a-zA-Z]{2,}$/ // basic domain validation like example.com
    //   )
    //   .required()
    //   .messages({
    //     "string.base": "Domain must be a string.",
    //     "string.empty": "Domain cannot be empty.",
    //     "string.pattern.base": "Invalid domain format.",
    //     "any.required": "Domain is required.",
    //   }),
    socketId: joi_1.default.string().allow(null, ""),
});
exports.updateAgentValidation = joi_1.default.object({
    agentId: joi_1.default.string().required().messages({
        "string.base": "AgentId must be a string.",
        "string.empty": "AgentId is required.",
        "any.required": "AgentId is required.",
    }),
    agentName: joi_1.default.string().trim().messages({
        "string.base": "Agent name must be a string.",
    }),
    agentType: joi_1.default.string()
        // .valid("data", "voice", "chat", "ai", 'retail-e-commerce-chat', "finance-banking-chat", "legal-services-chat", "real-estate-chat", "legal-services-chat", "customer-support-chat")
        .required()
        .messages({
        "string.base": "Agent type must be a string.",
        "any.only": "Agent type must be one of: data, voice, chat, ai, finance-banking-chat,real-estate-chat,legal-services-chat,customer-support-chat.",
        "any.required": "Agent type is required.",
    }),
    firstMessage: joi_1.default.string().trim().messages({
        "string.base": "First message must be a string.",
    }),
    // systemPrompt: Joi.string().trim().messages({
    //   "string.base": "System prompt must be a string.",
    // }),
    systemPrompt: joi_1.default.string().allow(null, ""),
    language: joi_1.default.string().trim().messages({
        "string.base": "Language must be a string.",
    }),
    // timezone: Joi.string().trim().messages({
    //   "string.base": "Timezone must be a string.",
    // }),
    timezone: joi_1.default.string().allow(null, ""),
    useMessageExactly: joi_1.default.boolean().default(false),
    additionalSystemPrompt: joi_1.default.string().allow(null, ""),
    agentVoice: joi_1.default.string().trim().messages({
        "string.base": "Agent voice must be a string.",
    }),
    temperature: joi_1.default.string().valid("low", "medium", "high").messages({
        "any.only": "Temperature must be one of: low, medium, or high.",
    }),
    max_duration: joi_1.default.string().messages({
        "string.base": "Max duration must be a string.",
    }),
    detailsToCollect: joi_1.default.array()
        .items(joi_1.default.string().valid("name", "dob", "phone", "email", "address"))
        .messages({
        "array.base": "Details to collect must be an array.",
        "array.includes": "Invalid value in detailsToCollect.",
    }),
    agentAudioRecording: joi_1.default.boolean().messages({
        "boolean.base": "Agent audio recording must be true or false.",
    }),
    agentTranscript: joi_1.default.boolean().messages({
        "boolean.base": "Agent transcript must be true or false.",
    }),
    idleReminder: joi_1.default.number().integer().min(1).messages({
        "number.base": "Idle reminder must be a number.",
        "number.min": "Idle reminder must be greater than 0.",
    }),
    token: joi_1.default.string().messages({
        "string.base": "Token must be a valid UUID.",
    }),
    ingestionIds: joi_1.default.array()
        .items(joi_1.default.string().uuid({ version: "uuidv4" }))
        .messages({
        "array.base": "ingestionIds must be an array.",
        "string.guid": "Each ingestionId must be a valid UUID.",
    }),
    socketId: joi_1.default.string().allow(null, ""),
    widgetHeaderColor: joi_1.default.string().allow(null, ""),
    widgetBubbleBackground: joi_1.default.string().allow(null, ""),
    widgetBubbleTextColor: joi_1.default.string().allow(null, ""),
    widgetIconColor: joi_1.default.string().allow(null, ""),
    widgetSendButtonColor: joi_1.default.string().allow(null, ""),
    widgetLoaderColor: joi_1.default.string().allow(null, ""),
});
exports.aiSessionListValidation = joi_1.default.object({
    agentId: joi_1.default.string().trim().allow("").optional().messages({
        "string.base": "AgentId must be a string.",
    }),
    channel: joi_1.default.string().valid("call", "chat").optional().messages({
        "string.base": "Channel must be a string.",
        "any.only": "Channel must be call or chat.",
    }),
    callUuid: joi_1.default.string().trim().allow("").optional().messages({
        "string.base": "CallUuid must be a string.",
    }),
    call_uuid: joi_1.default.string().trim().allow("").optional().messages({
        "string.base": "CallUuid must be a string.",
    }),
    limit: joi_1.default.number().integer().min(1).optional().messages({
        "number.base": "Limit must be a number.",
        "number.integer": "Limit must be a number.",
        "number.min": "Limit must be greater than 0.",
    }),
    page: joi_1.default.number().integer().min(1).optional().messages({
        "number.base": "Page must be a number.",
        "number.integer": "Page must be a number.",
        "number.min": "Page must be greater than 0.",
    }),
});
exports.aiVoicePreviewValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    short_name: joi_1.default.string().trim().empty().required().messages({
        "string.base": "Short name must be a string.",
        "string.empty": "Short name is required.",
        "any.required": "Short name is required.",
    }),
});
exports.aiSettingValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    type: joi_1.default.string().empty().required().messages({
        "string.base": "Type is a required field.",
        "string.empty": "Type is a required field.",
        "any.required": "Type is a required field.",
    }),
    name: joi_1.default.string().empty().required().messages({
        "string.base": "Service name is a required field.",
        "string.empty": "Service name is a required field.",
        "any.required": "Service name is a required field.",
    }),
    agentId: joi_1.default.string().allow(null, ""),
    // agentId: Joi.string().empty().required().messages({
    //   "string.base": "AgentId is a required field.",
    //   "string.empty": "AgentId is a required field.",
    //   "any.required": "AgentId is a required field.",
    // }),
});
exports.aiAttachedListValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    token: joi_1.default.string().empty().required().messages({
        "string.base": "Token is a required field.",
        "string.empty": "Token is a required field.",
        "any.required": "Token is a required field.",
    }),
    ingestionId: joi_1.default.string().empty().required().messages({
        "string.base": "IngestionId is a required field.",
        "string.empty": "IngestionId is a required field.",
        "any.required": "IngestionId is a required field.",
    }),
});
