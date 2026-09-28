import Joi from "joi";

/* What a super-admin may send to create or update one add-on catalogue row,
 * plus the plans it should be INCLUDED/ADD_ON/NOT_AVAILABLE on. Kept as
 * strict as the plan-status-active-default validator that came before it:
 * every enum is closed with .valid(), nothing free-typed reaches a column
 * that only means something as one of a fixed set of values.
 */

const planOverrideSchema = Joi.object({
    plan_uuid: Joi.string().uuid().required(),
    state: Joi.string().valid("INCLUDED", "ADD_ON", "NOT_AVAILABLE").required(),
    /* Only meaningful when state is ADD_ON; a plan-specific price different
       from the catalogue's own. Left null, the catalogue price applies. */
    override_price: Joi.number().min(0).allow(null).optional(),
});

export const addonUpsertValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        uuid: Joi.string().uuid().optional(),
        addon_key: Joi.string()
            .trim()
            .lowercase()
            .pattern(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/)
            .required()
            .messages({
                "string.pattern.base": "Key must be lowercase letters, numbers and hyphens only, 3-40 characters, and cannot start or end with a hyphen.",
            }),
        name: Joi.string().trim().min(3).max(120).required(),
        price: Joi.number().min(0).required(),
        setup_fee: Joi.number().min(0).default(0),
        per: Joi.string().valid("seat", "number", "brand", "device", "account", "GB").required(),
        max_qty: Joi.number().integer().min(0).max(100000).default(0),
        purchasable: Joi.boolean().default(true),
        /* Required exactly when the add-on cannot be bought here, so the
           screen always has something to say instead of a blank refusal. */
        reason: Joi.string()
            .trim()
            .max(255)
            .when("purchasable", { is: false, then: Joi.required(), otherwise: Joi.allow(null, "").optional() }),
        entitlement_key: Joi.string().trim().max(160).allow(null, "").optional(),
        grants: Joi.object().pattern(Joi.string(), Joi.number()).allow(null).optional(),
        status: Joi.string().valid("A", "D").optional(),
        sort_order: Joi.number().integer().min(0).max(999).default(0),
        plan_overrides: Joi.array().items(planOverrideSchema).max(500).default([]),
    });

export const addonListValidation = Joi.object()
    .options({ abortEarly: false })
    .keys({
        length: Joi.alternatives(Joi.string(), Joi.number()).optional(),
        page: Joi.alternatives(Joi.string(), Joi.number()).optional(),
        search: Joi.string().allow(null, "").optional(),
        sort_col: Joi.string().optional(),
        sort_dir: Joi.string().valid("ASC", "DESC", "asc", "desc").optional(),
    });
