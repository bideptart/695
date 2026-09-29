{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.callScriptByIdValidation = exports.CallScriptPaginationSchema = exports.callScriptUuidValidation = exports.addCallScriptValidation = void 0;
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
const userDetailSchema = joi_1.default.object().unknown(true).optional();
const dialMethodFilterValues = ['PREDICTIVE', 'PROGRESSIVE', 'PREVIEW', 'QUEUE'];
const statusValues = ['draft', 'published'];
/* One page of a script: see helpers/CallScriptPages.ts for what the parts
   mean. The shape is checked here; whether the rules point at real pages is
   checked in the repository, which can see every page at once. */
const pageRuleSchema = joi_1.default.object({
    on: joi_1.default.string().valid('choice', 'disposition').required(),
    value: joi_1.default.string().trim().max(80).required(),
    page: joi_1.default.string().trim().max(64).required(),
});
const pageSchema = joi_1.default.object({
    id: joi_1.default.string().trim().max(64).required(),
    title: joi_1.default.string().trim().max(80).allow('', null),
    body: joi_1.default.array().items(joi_1.default.object()).min(1).required().messages({
        "array.min": "Every page needs some text",
        "any.required": "Every page needs some text",
    }),
    choices: joi_1.default.array().items(joi_1.default.string().trim().max(60)).max(8),
    rules: joi_1.default.array().items(pageRuleSchema).max(24),
});
exports.addCallScriptValidation = joi_1.default.object({
    name: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Name is required",
        "string.empty": "Name is required",
        "any.required": "Name is required",
    }),
    script: joi_1.default.array()
        .items(joi_1.default.object().required())
        .min(1)
        .required()
        .messages({
        "array.base": "Call Script data format is invalid",
        "array.min": "Call Script content cannot be empty",
        "any.required": "Call Script content is required",
    }),
    dialMethod: joi_1.default.string()
        .valid('PREDICTIVE', 'PROGRESSIVE', 'PREVIEW', 'QUEUE', 'CLIENT')
        .required()
        .messages({
        'any.only': 'dialMethod must be PREVIEW, PROGRESSIVE ,PREDICTIVE or CLIENT',
        'any.required': 'dialMethod is required',
    }),
    uuid: joi_1.default.string().allow(null, ""),
    client_uuid: joi_1.default.string().trim().optional().allow(null, ""),
    isTemplate: joi_1.default.boolean().optional(),
    description: joi_1.default.string().trim().max(200).allow(null, "").optional(),
    status: joi_1.default.string().valid(...statusValues).optional().messages({
        'any.only': 'status must be draft or published',
    }),
    pages: joi_1.default.array().items(pageSchema).max(30).optional().messages({
        "array.max": "A script can have at most 30 pages",
    }),
    userDetail: userDetailSchema
});
exports.callScriptUuidValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    uuid: joi_1.default.string().empty().required().trim(true).messages({
        'string.base': 'Call Script uuid is required.',
        "string.empty": 'Call Script uuid is required',
        "any.required": 'Call Script uuid is required',
    }),
    userDetail: userDetailSchema
});
const allowedFields = ['name', 'dialMethod', 'isTemplate', 'status'];
const strictFilters = joi_1.default.array().items(joi_1.default.object({
    key: joi_1.default.string().valid(...allowedFields).required(),
    value: joi_1.default.when('key', {
        is: 'dialMethod',
        then: joi_1.default.alternatives().try(joi_1.default.string().valid(...dialMethodFilterValues), joi_1.default.array().items(joi_1.default.string().valid(...dialMethodFilterValues)).min(1)).required(),
        otherwise: joi_1.default.when('key', {
            is: 'status',
            then: joi_1.default.string().valid(...statusValues).required(),
            otherwise: joi_1.default.alternatives().try(joi_1.default.string(), joi_1.default.number(), joi_1.default.boolean()).required()
        })
    })
}));
exports.CallScriptPaginationSchema = joi_1.default.object({
    page: joi_1.default.number().integer().min(1).default(1),
    limit: joi_1.default.number().integer().min(1).max(200).default(25),
    search: joi_1.default.string().allow('').trim().optional(),
    client_uuid: joi_1.default.string().allow('').trim().optional(),
    sort: joi_1.default.object({
        key: joi_1.default.string().required(),
        desc: joi_1.default.boolean().required()
    }).optional(),
    // Strict filters validation
    filters: strictFilters,
    userDetail: userDetailSchema
}).unknown(false);
/* script-answers-report:schema:begin */
/* The answers report: one script, a date range, and at most a campaign or a
   queue to narrow the calls to. Dates are ISO strings (a bare day is read as
   that whole day). `text_limit` is how many of the latest written answers
   to return per free-text question. */
exports.scriptAnswersReportValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    scriptId: joi_1.default.string().hex().length(24).required().messages({
        'any.required': 'Pick a script to report on',
        'string.hex': 'scriptId must be a call script id',
        'string.length': 'scriptId must be a call script id',
    }),
    from: joi_1.default.string().trim().min(10).max(40).required().messages({
        'any.required': 'A start date is required',
    }),
    to: joi_1.default.string().trim().min(10).max(40).required().messages({
        'any.required': 'An end date is required',
    }),
    campaignId: joi_1.default.string().hex().length(24).optional().allow(null, ""),
    queueUuid: joi_1.default.string().hex().length(24).optional().allow(null, ""),
    text_limit: joi_1.default.number().integer().min(1).max(100).optional(),
    userDetail: userDetailSchema
}).unknown(false);
/* script-answers-report:schema:end */
exports.callScriptByIdValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    scriptId: joi_1.default.string().hex().length(24).required(),
    userDetail: userDetailSchema
}).unknown(false);


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/CallScript.ts?
}