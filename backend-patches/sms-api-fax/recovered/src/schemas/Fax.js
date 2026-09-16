{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.faxListSchema = exports.faxValidation = void 0;
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
exports.faxValidation = joi_1.default.object()
    .options({ abortEarly: false })
    .keys({
    from: joi_1.default.string().empty().required().messages({
        "string.base": "From is required",
        "string.empty": "From is required",
        "any.required": "From is required",
    }),
    to: joi_1.default.string().empty().required().messages({
        "string.base": "To is required",
        "string.empty": "To is required",
        "any.required": "To is required",
    }),
    mediaUrl: joi_1.default.string()
        .uri({ scheme: ["http", "https"] })
        .required()
        .messages({
        "string.base": "Media URL is required",
        "string.empty": "Media URL is required",
        "string.uri": "Media URL must be a valid URL",
        "any.required": "Media URL is required",
    }),
    pageCount: joi_1.default.number().integer().min(1).required().messages({
        "number.base": "Page Count must be a number",
        "number.integer": "Page Count must be an integer",
        "number.min": "Page Count must be greater than 0",
        "any.required": "Page Count is required",
    }),
    telnyx_details: joi_1.default.object({
        telnyx_api_key: joi_1.default.string().trim().required().messages({
            "string.empty": "Telnyx API key is required",
            "any.required": "Telnyx API key is required",
        }),
        telnyx_fax_connection_id: joi_1.default.string().trim().required().messages({
            "string.empty": "Telnyx fax connection ID is required",
            "any.required": "Telnyx fax connection ID is required",
        }),
    })
        .required()
        .messages({
        "object.base": "Telnyx details must be an object",
        "any.required": "Telnyx details are required",
    }),
    direction: joi_1.default.string().allow(null, ""),
    receiver_uuid: joi_1.default.string().allow(null, ""),
    receiver_companyId: joi_1.default.string().allow(null, ""),
    receiver_full_name: joi_1.default.string().allow(null, ""),
    receiver_profile: joi_1.default.string().allow(null, ""),
    user_details: joi_1.default.object().allow(null, ""),
    destination_country: joi_1.default.string().allow(null, ""),
    filename: joi_1.default.string().allow(null, ""),
    connectionId: joi_1.default.string().allow(null, ""),
    storeMedia: joi_1.default.boolean().allow(null, ""),
    storePreview: joi_1.default.boolean().allow(null, ""),
    previewFormat: joi_1.default.string().valid("pdf", "tiff").allow(null, ""),
    clientState: joi_1.default.string().allow(null, ""),
    quality: joi_1.default.string().allow(null, ""),
    fax_rate: joi_1.default.number().positive().required(),
    fax_cost: joi_1.default.number().positive().required(),
    usage_charge_deducted: joi_1.default.boolean().allow(null, ""),
    usage_webhook_fulfilled: joi_1.default.boolean().allow(null, ""),
    usage_deducted_amount: joi_1.default.number().allow(null, ""),
    usage_credits_deducted: joi_1.default.number().min(0).allow(null, ""),
    usage_wallet_deducted: joi_1.default.number().min(0).allow(null, ""),
})
    .unknown(false);
exports.faxListSchema = joi_1.default.object({
    search: joi_1.default.string().trim().allow("", null).lowercase(),
    page: joi_1.default.number().integer().min(1).default(1),
    limit: joi_1.default.number().integer().min(1).max(200).default(25),
    sort: joi_1.default.object({
        key: joi_1.default.string().default("createdAt"),
        desc: joi_1.default.boolean().default(true),
    }).default({ key: "createdAt", desc: true }),
    filters: joi_1.default.object({
        faxMessageId: joi_1.default.string().trim().required().messages({
            "string.empty": "Fax MessageId cannot be empty",
            "any.required": "Fax MessageId is required to fetch the message list",
        }),
    }).required(),
}).unknown(false);


//# sourceURL=webpack://callmama-sms-api/./src/schemas/Fax.ts?
}