"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.addonListValidation = exports.addonUpsertValidation = void 0;
const joi_1 = __importDefault(require("joi"));
/* What a super-admin may send to create or update one add-on catalogue row,
 * plus the plans it should be INCLUDED/ADD_ON/NOT_AVAILABLE on. Kept as
 * strict as the plan-status-active-default validator that came before it:
 * every enum is closed with .valid(), nothing free-typed reaches a column
 * that only means something as one of a fixed set of values.
 */
const planOverrideSchema = joi_1.default.object({
    /*MCM_PLAN_ID_V1*/
    /* A plan id is a key, not a GUID (helpers/planId). The handler looks
       every plan in the list up before it writes anything. */
    plan_uuid: require("../helpers/planId").rule(joi_1.default).required(),
    state: joi_1.default.string().valid("INCLUDED", "ADD_ON", "NOT_AVAILABLE").required(),
    /* Only meaningful when state is ADD_ON; a plan-specific price different
       from the catalogue's own. Left null, the catalogue price applies. */
    override_price: joi_1.default.number().min(0).allow(null).optional(),
});
exports.addonUpsertValidation = joi_1.default.object()
    .options({ abortEarly: false })
    .keys({
    uuid: joi_1.default.string().uuid().optional(),
    addon_key: joi_1.default.string()
        .trim()
        .lowercase()
        .pattern(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/)
        .required()
        .messages({
        "string.pattern.base": "Key must be lowercase letters, numbers and hyphens only, 3-40 characters, and cannot start or end with a hyphen.",
    }),
    name: joi_1.default.string().trim().min(3).max(120).required(),
    price: joi_1.default.number().min(0).required(),
    setup_fee: joi_1.default.number().min(0).default(0),
    per: joi_1.default.string().valid("seat", "number", "brand", "device", "account", "GB").required(),
    max_qty: joi_1.default.number().integer().min(0).max(100000).default(0),
    purchasable: joi_1.default.boolean().default(true),
    /* Required exactly when the add-on cannot be bought here, so the
       screen always has something to say instead of a blank refusal. */
    reason: joi_1.default.string()
        .trim()
        .max(255)
        .when("purchasable", { is: false, then: joi_1.default.required(), otherwise: joi_1.default.allow(null, "").optional() }),
    entitlement_key: joi_1.default.string().trim().max(160).allow(null, "").optional(),
    grants: joi_1.default.object().pattern(joi_1.default.string(), joi_1.default.number()).allow(null).optional(),
    status: joi_1.default.string().valid("A", "D").optional(),
    sort_order: joi_1.default.number().integer().min(0).max(999).default(0),
    plan_overrides: joi_1.default.array().items(planOverrideSchema).max(500).default([]),
});
exports.addonListValidation = joi_1.default.object()
    .options({ abortEarly: false })
    .keys({
    length: joi_1.default.alternatives(joi_1.default.string(), joi_1.default.number()).optional(),
    /* addon-list-accepts-limit: the portal's shared table sends `limit`, never
       `length`. Rejecting it answered 422 before the handler ever ran. Same
       type as `length`; the schema stays closed to everything else. */
    limit: joi_1.default.alternatives(joi_1.default.string(), joi_1.default.number()).optional(),
    page: joi_1.default.alternatives(joi_1.default.string(), joi_1.default.number()).optional(),
    search: joi_1.default.string().allow(null, "").optional(),
    sort_col: joi_1.default.string().optional(),
    sort_dir: joi_1.default.string().valid("ASC", "DESC", "asc", "desc").optional(),
});
/*MCM_PLAN_ID_CUT d27a5cc6c46b*/
