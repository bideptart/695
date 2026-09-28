import Joi from "joi";

export const aiAgentTypeValidation = Joi.object({
    type: Joi.string().valid('voice', 'chat').required().messages({
    'any.required': 'Type is required.',
    'string.base': 'Type must be a string.',
    'any.only': 'Type must be either voice or chat.'
    })
});

export const aiAgentStatusValidation = Joi.object({
  agentType: Joi.string().valid("voice", "chat").required().messages({
    "string.base": "Agent type must be a string.",
    "any.only": "Agent type must be either voice or chat.",
    "any.required": "Agent type is required.",
  }),
  agentId: Joi.string().trim().required().messages({
    "string.base": "Agent ID must be a string.",
    "string.empty": "Agent ID is required.",
    "any.required": "Agent ID is required.",
  }),
  status: Joi.string().valid("active", "inactive").required().messages({
    "string.base": "Status must be a string.",
    "any.only": "Status must be either active or inactive.",
    "any.required": "Status is required.",
  }),
});

export const aiTransferCallValidation = Joi.object({
  uuid: Joi.string().trim().required().messages({
    "string.base": "UUID must be a string.",
    "string.empty": "UUID is required.",
    "any.required": "UUID is required.",
  }),
  type: Joi.string().trim().required().messages({
    "string.base": "Type must be a string.",
    "string.empty": "Type is required.",
    "any.required": "Type is required.",
  }),
  value: Joi.string().trim().required().messages({
    "string.base": "Value must be a string.",
    "string.empty": "Value is required.",
    "any.required": "Value is required.",
  }),
}).unknown(true);

const analyticsDate = (label: string) =>
  Joi.string()
    .trim()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required()
    .messages({
      "string.base": `${label} must be a string.`,
      "string.empty": `${label} is required.`,
      "string.pattern.base": `${label} must be in YYYY-MM-DD format.`,
      "any.required": `${label} is required.`,
    });

export const aiReceptionistAnalyticsValidation = Joi.object({
  startDate: analyticsDate("Start date"),
  endDate: analyticsDate("End date"),
}).unknown(true);

export const aiChatAgentAnalyticsValidation = Joi.object({
  startDate: analyticsDate("Start date"),
  endDate: analyticsDate("End date"),
}).unknown(true);

const optionalStringArray = (label: string, validateUrl = false) =>
  Joi.array()
    .items(
      (validateUrl
        ? Joi.string()
            .trim()
            .uri({ scheme: [/https?/] })
            .messages({
              "string.base": `${label} must contain valid URLs.`,
              "string.empty": `${label} must contain valid URLs.`,
              "string.uri": `${label} must contain valid URLs.`,
            })
        : Joi.string()
            .trim()
            .messages({
              "string.base": `${label} must contain strings.`,
              "string.empty": `${label} must contain valid values.`,
            })),
    )
    .optional()
    .messages({
      "array.base": `${label} must be an array.`,
    });

export const summarizeKnowledgeBaseValidation = Joi.object({
  crawl_url: optionalStringArray("Crawl URL", true),
  url: optionalStringArray("URL", true),
  text: optionalStringArray("Text"),
  pdf: optionalStringArray("PDF"),
})
  .custom((value, helpers) => {
    const hasArrayValue = (input: unknown) =>
      Array.isArray(input) &&
      input.some((item) => String(item ?? "").trim().length > 0);

    if (
      hasArrayValue(value?.crawl_url) ||
      hasArrayValue(value?.url) ||
      hasArrayValue(value?.text) ||
      hasArrayValue(value?.pdf)
    ) {
      return value;
    }

    return helpers.error("any.invalid");
  })
  .messages({
    "any.invalid": "At least one of crawl_url, url, text, or pdf must have a valid value.",
  });

export const generateKnowledgeBaseFaqValidation = Joi.object({
  crawl_url: optionalStringArray("Crawl URL", true),
  url: optionalStringArray("URL", true),
  text: optionalStringArray("Text"),
})
  .custom((value, helpers) => {
    const hasArrayValue = (input: unknown) =>
      Array.isArray(input) &&
      input.some((item) => String(item ?? "").trim().length > 0);

    if (
      hasArrayValue(value?.crawl_url) ||
      hasArrayValue(value?.url) ||
      hasArrayValue(value?.text)
    ) {
      return value;
    }

    return helpers.error("any.invalid");
  })
  .messages({
    "any.invalid": "At least one of crawl_url, url, or text must have a valid value.",
  });

export const knowledgeBaseReviewJobValidation = summarizeKnowledgeBaseValidation.keys({
  reviewSessionId: Joi.string().trim().max(128).optional(),
});

export const knowledgeBaseReviewJobStatusValidation = Joi.object({
  jobId: Joi.string().trim().required().messages({
    "string.base": "Job id must be a string.",
    "string.empty": "Job id is required.",
    "any.required": "Job id is required.",
  }),
});

export const knowledgeBaseReviewJobCleanupValidation = Joi.object({
  jobIds: Joi.array().items(Joi.string().trim()).optional().messages({
    "array.base": "Job ids must be an array.",
  }),
});

const detailsToCollectValidation = Joi.object({
  name: Joi.string().valid("mandatory", "optional"),
  dob: Joi.string().valid("mandatory", "optional"),
  phone: Joi.string().valid("mandatory", "optional"),
  email: Joi.string().valid("mandatory", "optional"),
  address: Joi.string().valid("mandatory", "optional"),
}).messages({
  "object.base": "Details to collect must be an object.",
  "any.only": "Each detail must be either mandatory or optional.",
});

const agentNameValidation = (label: string) =>
  Joi.string()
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

const agentForwardCallActionsValidation = Joi.object({
  temperature: Joi.string().valid("low", "medium", "high").required().messages({
    "any.only": "Temperature must be one of: low, medium, or high.",
    "any.required": "Temperature is required.",
  }),
  data_agent: Joi.object({
    details_to_collect: detailsToCollectValidation,
  }).allow(null).unknown(true),
}).unknown(true);

const isForwardActionFlagEnabled = (value: unknown) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (value === undefined) return true;
  if (value === null) return false;
  return ["true", "1", "yes", "y", "on", "enabled"].includes(
    String(value).trim().toLowerCase(),
  );
};

const hasForwardActionValue = (value: unknown) => {
  if (typeof value === "string") return value.trim().length > 0;
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  return Boolean(
    String(data.value || data.id || data.uuid || data.manager_id || "").trim(),
  );
};

const chatForwardCallActionsValidation = agentForwardCallActionsValidation.keys({
  manager: Joi.any().optional().allow(null, ""),
  call_handling: Joi.object({
    business_hours: Joi.object({
      value: Joi.any().optional().allow(null, ""),
    }).unknown(true).optional(),
  }).unknown(true).optional(),
})
  .unknown(true)
  .custom((value, helpers) => {
    const handoffEnabled = isForwardActionFlagEnabled(
      value?.enableHumanHandoff ?? value?.enable_human_handoff ?? value?.handoff?.enabled,
    );
    const callbackEnabled = isForwardActionFlagEnabled(
      value?.enableCallbackScheduling ?? value?.enable_callback_scheduling ?? false,
    );

    if (
      handoffEnabled &&
      !hasForwardActionValue(value?.call_handling?.business_hours?.value)
    ) {
      return helpers.error("any.invalid");
    }

    if ((handoffEnabled || callbackEnabled) && !hasForwardActionValue(value?.manager)) {
      return helpers.error("any.invalid");
    }

    return value;
  })
  .messages({
    "any.invalid":
      "Chat queue is required when human handoff is enabled, and manager is required when handoff or callback is enabled.",
  });

const agentString = (label: string) =>
  Joi.string().trim().messages({
    "string.base": `${label} must be a string.`,
    "string.empty": `${label} is required.`,
    "any.required": `${label} is required.`,
  });

const commonAgentFields = {
  agentName: agentString("Agent name"),
  agentType: agentString("Agent type"),
  company: Joi.string().allow("", null).optional().default(null),
  role: Joi.string().allow("", null).optional().default(null),
  description: Joi.string().allow("", null).optional().default(null),
  status: Joi.string().valid("active", "inactive").optional().messages({
    "string.base": "Status must be a string.",
    "any.only": "Status must be either active or inactive.",
  }),
  firstMessage: agentString("First message"),
  systemPrompt: Joi.string().allow("", null),
  language: agentString("Language"),
  timezone: Joi.string().allow(null, ""),
  callbackBusinessTimezone: Joi.string().allow(null, ""),
  agentVoice: agentString("Agent voice"),
  agentVoiceGender: Joi.string().valid("female", "male", "neutral", "").allow(null, ""),
  forward_call_actions: agentForwardCallActionsValidation,
  socketId: Joi.string().allow(null, ""),
  text_uuid: Joi.array().optional().empty(true),
  url_uuid: Joi.array().optional().empty(true),
  pdf_uuid: Joi.array().optional().empty(true),
  site_uuid: Joi.string().trim().allow(null, ""),
};

const chatAgentFields = {
  agentName: agentNameValidation("Agent name"),
  agentAudioRecording: Joi.alternatives().try(
    Joi.boolean(),
    Joi.string().allow(null, ""),
  ),
  agentTranscript: Joi.alternatives().try(
    Joi.boolean(),
    Joi.string().allow(null, ""),
  ),
  idleReminder: Joi.alternatives().try(
    Joi.number().integer().min(1),
    Joi.string().allow(null, ""),
  ),
  ingestionIds: Joi.array()
    .items(
      Joi.string()
        .uuid({ version: "uuidv4" })
        .allow(null, ""),
    )
    .allow(null)
    .messages({
      "array.base": "ingestionIds must be an array.",
      "string.guid": "Each ingestionId must be a valid UUID.",
    }),
  domain: Joi.string().allow(null, ""),
  useMessageExactly: Joi.boolean().default(false),
  additionalSystemPrompt: Joi.string().allow(null, ""),
  widgetHeaderColor: Joi.string().allow(null, ""),
  widgetBubbleBackground: Joi.string().allow(null, ""),
  widgetBubbleTextColor: Joi.string().allow(null, ""),
  widgetIconColor: Joi.string().allow(null, ""),
  widgetSendButtonColor: Joi.string().allow(null, ""),
  widgetLoaderColor: Joi.string().allow(null, ""),
};

const receptionistAgentValidation = Joi.object(commonAgentFields).unknown(true);
const chatAgentValidation = Joi.object({
  ...commonAgentFields,
  ...chatAgentFields,
  forward_call_actions: chatForwardCallActionsValidation,
}).unknown(true);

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

const requireFields = (
  schema: Joi.ObjectSchema,
  fields: string[],
) => schema.fork(fields, (field) => field.required());

export const aiReceptionistCreateValidation = requireFields(
  receptionistAgentValidation,
  createRequiredFields,
).unknown(true);

export const aiReceptionistUpdateValidation = requireFields(
  receptionistAgentValidation.append(agentIdValidation),
  ["agentId", "agentType", "firstMessage"],
).unknown(true);

export const aiChatAgentCreateValidation = requireFields(
  chatAgentValidation,
  createRequiredFields,
).unknown(true);

export const aiChatAgentUpdateValidation = requireFields(
  chatAgentValidation.append(agentIdValidation),
  ["agentId"],
).unknown(true);

export const addUrlValidation = Joi.object().options({ abortEarly: false, }).keys({
  name: Joi.string().empty().required().messages({
    "string.base": "Name is a required field.",
    "string.empty": "Name is a required field.",
    "any.required": "Name is a required field.",
  }),
  scope: Joi.string().empty().required().messages({
    "string.base": "Scope  is a required field.",
    "string.empty": "Scope  is a required field.",
    "any.required": "Scope  is a required field.",
  }),
  // agentId: Joi.string().empty().required().messages({
  //   "string.base": "AgentId is a required field.",
  //   "string.empty": "AgentId is a required field.",
  //   "any.required": "AgentId is a required field.",
  // }),
  token: Joi.string().allow(null, ""),

  url: Joi.string()
    .trim()
    .pattern(/^(https?:\/\/)?([\w-]+(\.[\w-]+)+)(\/[^\s]*)?$/)
    .allow(null, "")
    .messages({
      "string.base": "URL must be a string.",
      "string.empty": "URL is a required field.",
      "any.required": "URL is a required field.",
      "string.pattern.base": "Please enter a valid URL.",
    }),
  urls: Joi.array()
    .items(
      Joi.string()
        .trim()
        .pattern(/^(https?:\/\/)?([\w-]+(\.[\w-]+)+)(\/[^\s]*)?$/),
    )
    .min(1),
  socketId: Joi.string().allow(null, ""),
}).or("url", "urls");

export const addContentValidation = Joi.object().options({ abortEarly: false }).keys({
  name: Joi.string().empty().required().messages({
    "string.base": "Name is a required field.",
    "string.empty": "Name is a required field.",
    "any.required": "Name is a required field.",
  }),
  scope: Joi.string().empty().required().messages({
    "string.base": "Scope  is a required field.",
    "string.empty": "Scope  is a required field.",
    "any.required": "Scope  is a required field.",
  }),
  // agentId: Joi.string().empty().required().messages({
  //   "string.base": "AgentId is a required field.",
  //   "string.empty": "AgentId is a required field.",
  //   "any.required": "AgentId is a required field.",
  // }),
  text: Joi.string().empty().required().messages({
    "string.base": "Text is a required field.",
    "string.empty": "Text is a required field.",
    "any.required": "Text is a required field.",
  }),
  metadata: Joi.object().optional(),
  token: Joi.string().allow(null, ""),
  socketId: Joi.string().allow(null, ""),
  ingestionId: Joi.string().allow(null, ""),
});

export const createAgentValidation = Joi.object({
  agentName: Joi.string().trim().empty().required().messages({
    "string.base": "Agent name must be a string.",
    "string.empty": "Agent name is required.",
    "any.required": "Agent name is required.",
  }),

  agentType: Joi.string()
    // .valid("data", "voice", "chat", "ai", 'retail-e-commerce-chat', "finance-banking-chat", "legal-services-chat", "real-estate-chat", "legal-services-chat", "customer-support-chat")
    .required()
    .messages({
      "string.base": "Agent type must be a string.",
      "any.only": "Agent type must be one of: data, voice, chat, ai, finance-banking-chat,real-estate-chat,legal-services-chat,customer-support-chat.",
      "any.required": "Agent type is required.",
    }),

  firstMessage: Joi.string().empty().trim().required().messages({
    "string.base": "First message is required.",
    "string.empty": "First message is required.",
    "any.required": "First message is required.",
  }),
  systemPrompt: Joi.string().allow(null, ""),
  widgetHeaderColor: Joi.string().allow(null, ""),
  widgetBubbleBackground: Joi.string().allow(null, ""),
  widgetBubbleTextColor: Joi.string().allow(null, ""),
  widgetIconColor: Joi.string().allow(null, ""),
  widgetSendButtonColor: Joi.string().allow(null, ""),
  widgetLoaderColor: Joi.string().allow(null, ""),
  // systemPrompt: Joi.string().trim().empty().required().messages({
  //   "string.base": "System prompt is required.",
  //   "string.empty": "System prompt is required.",
  //   "any.required": "System prompt is required.",
  // }),

  language: Joi.string().trim().empty().required().messages({
    "string.base": "Language is required.",
    "string.empty": "Language is required.",
    "any.required": "Language is required.",
  }),
  timezone: Joi.string().allow(null, ""),
  useMessageExactly: Joi.boolean().default(false),
  additionalSystemPrompt: Joi.string().allow(null, ""),


  // timezone: Joi.string().trim().empty().required().messages({
  //   "string.base": "Timezone is required.",
  //   "string.empty": "Timezone is required.",
  //   "any.required": "Timezone is required.",
  // }),

  agentVoice: Joi.string().trim().empty().required().messages({
    "string.empty": "Agent voice is required.",
  }),

  temperature: Joi.string().valid("low", "medium", "high").required().messages({
    "any.only": "Temperature must be one of: low, medium, or high.",
    "any.required": "Temperature is required.",
  }),

  max_duration: Joi.string().required().messages({
    "string.base": "Max duration is required..",
    "any.required": "Max duration is required.",
  }),

  detailsToCollect: Joi.array()
    .items(Joi.string().valid("name", "dob", "phone", "email", "address"))
    .min(0)
    .required()
    .messages({
      "array.base": "Details to collect must be an array.",
      "array.includes": "Invalid value in detailsToCollect.",
      "array.min": "At least one detail must be selected to collect.",
      "any.required": "Details to collect are required.",
    }),

  agentAudioRecording: Joi.boolean().required().messages({
    "boolean.base": "Agent audio recording must be true or false.",
    "any.required": "Agent audio recording is required.",
  }),

  agentTranscript: Joi.boolean().required().messages({
    "boolean.base": "Agent transcript must be true or false.",
    "any.required": "Agent transcript is required.",
  }),

  idleReminder: Joi.number().integer().min(1).required().messages({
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

  ingestionIds: Joi.array()
    .items(
      Joi.string()
        .uuid({ version: "uuidv4" })
        .allow(null, "")
    )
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

  socketId: Joi.string().allow(null, ""),
});

export const updateAgentValidation = Joi.object({
  agentId: Joi.string().required().messages({
    "string.base": "AgentId must be a string.",
    "string.empty": "AgentId is required.",
    "any.required": "AgentId is required.",
  }),

  agentName: Joi.string().trim().messages({
    "string.base": "Agent name must be a string.",
  }),

  agentType: Joi.string()
    // .valid("data", "voice", "chat", "ai", 'retail-e-commerce-chat', "finance-banking-chat", "legal-services-chat", "real-estate-chat", "legal-services-chat", "customer-support-chat")
    .required()
    .messages({
      "string.base": "Agent type must be a string.",
      "any.only": "Agent type must be one of: data, voice, chat, ai, finance-banking-chat,real-estate-chat,legal-services-chat,customer-support-chat.",
      "any.required": "Agent type is required.",
    }),

  firstMessage: Joi.string().trim().messages({
    "string.base": "First message must be a string.",
  }),

  // systemPrompt: Joi.string().trim().messages({
  //   "string.base": "System prompt must be a string.",
  // }),
  systemPrompt: Joi.string().allow(null, ""),

  language: Joi.string().trim().messages({
    "string.base": "Language must be a string.",
  }),

  // timezone: Joi.string().trim().messages({
  //   "string.base": "Timezone must be a string.",
  // }),
  timezone: Joi.string().allow(null, ""),
  useMessageExactly: Joi.boolean().default(false),
  additionalSystemPrompt: Joi.string().allow(null, ""),

  agentVoice: Joi.string().trim().messages({
    "string.base": "Agent voice must be a string.",
  }),

  temperature: Joi.string().valid("low", "medium", "high").messages({
    "any.only": "Temperature must be one of: low, medium, or high.",
  }),

  max_duration: Joi.string().messages({
    "string.base": "Max duration must be a string.",
  }),

  detailsToCollect: Joi.array()
    .items(Joi.string().valid("name", "dob", "phone", "email", "address"))
    .messages({
      "array.base": "Details to collect must be an array.",
      "array.includes": "Invalid value in detailsToCollect.",
    }),

  agentAudioRecording: Joi.boolean().messages({
    "boolean.base": "Agent audio recording must be true or false.",
  }),

  agentTranscript: Joi.boolean().messages({
    "boolean.base": "Agent transcript must be true or false.",
  }),

  idleReminder: Joi.number().integer().min(1).messages({
    "number.base": "Idle reminder must be a number.",
    "number.min": "Idle reminder must be greater than 0.",
  }),

  token: Joi.string().messages({
    "string.base": "Token must be a valid UUID.",
  }),

  ingestionIds: Joi.array()
    .items(Joi.string().uuid({ version: "uuidv4" }))
    .messages({
      "array.base": "ingestionIds must be an array.",
      "string.guid": "Each ingestionId must be a valid UUID.",
    }),

  socketId: Joi.string().allow(null, ""),
  widgetHeaderColor: Joi.string().allow(null, ""),
  widgetBubbleBackground: Joi.string().allow(null, ""),
  widgetBubbleTextColor: Joi.string().allow(null, ""),
  widgetIconColor: Joi.string().allow(null, ""),
  widgetSendButtonColor: Joi.string().allow(null, ""),
  widgetLoaderColor: Joi.string().allow(null, ""),
});

export const aiSessionListValidation = Joi.object({
  agentId: Joi.string().trim().allow("").optional().messages({
    "string.base": "AgentId must be a string.",
  }),
  channel: Joi.string().valid("call", "chat").optional().messages({
    "string.base": "Channel must be a string.",
    "any.only": "Channel must be call or chat.",
  }),
  callUuid: Joi.string().trim().allow("").optional().messages({
    "string.base": "CallUuid must be a string.",
  }),
  call_uuid: Joi.string().trim().allow("").optional().messages({
    "string.base": "CallUuid must be a string.",
  }),
  limit: Joi.number().integer().min(1).optional().messages({
    "number.base": "Limit must be a number.",
    "number.integer": "Limit must be a number.",
    "number.min": "Limit must be greater than 0.",
  }),
  page: Joi.number().integer().min(1).optional().messages({
    "number.base": "Page must be a number.",
    "number.integer": "Page must be a number.",
    "number.min": "Page must be greater than 0.",
  }),
});

export const aiVoicePreviewValidation = Joi.object().options({ abortEarly: false }).keys({
  short_name: Joi.string().trim().empty().required().messages({
    "string.base": "Short name must be a string.",
    "string.empty": "Short name is required.",
    "any.required": "Short name is required.",
  }),
});

export const aiSettingValidation = Joi.object().options({ abortEarly: false }).keys({
  type: Joi.string().empty().required().messages({
    "string.base": "Type is a required field.",
    "string.empty": "Type is a required field.",
    "any.required": "Type is a required field.",
  }),

  name: Joi.string().empty().required().messages({
    "string.base": "Service name is a required field.",
    "string.empty": "Service name is a required field.",
    "any.required": "Service name is a required field.",
  }),
  agentId: Joi.string().allow(null, ""),
  // agentId: Joi.string().empty().required().messages({
  //   "string.base": "AgentId is a required field.",
  //   "string.empty": "AgentId is a required field.",
  //   "any.required": "AgentId is a required field.",
  // }),
});

export const aiAttachedListValidation = Joi.object().options({ abortEarly: false }).keys({
  token: Joi.string().empty().required().messages({
    "string.base": "Token is a required field.",
    "string.empty": "Token is a required field.",
    "any.required": "Token is a required field.",
  }),
  ingestionId: Joi.string().empty().required().messages({
    "string.base": "IngestionId is a required field.",
    "string.empty": "IngestionId is a required field.",
    "any.required": "IngestionId is a required field.",
  }),
});
