/* Security + regression tests for the addon-catalogue admin validator. No
   database, no running server - built the same way as
   backend-patches/plan-status-default/test_plan_status_default.cjs: the
   real Joi schema, copied verbatim from src/validators/AddonValidator.ts,
   run against valid input, attack input, and a genuine negative control.

   Run: DEFAULT_API_DIR=/path/to/default-api node test_addon_validator.cjs
   Defaults to /home/ucaas/UCAAS/mcm-repos/default-api when unset. */
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const apiDir = process.env.DEFAULT_API_DIR || "/home/ucaas/UCAAS/mcm-repos/default-api";
let Joi;
try {
  Joi = require(path.join(apiDir, "node_modules", "joi"));
} catch (e) {
  console.error(`Could not load "joi" from ${apiDir}/node_modules. Point DEFAULT_API_DIR at a default-api checkout with dependencies installed.`);
  throw e;
}

let n = 0;
const ok = (c, why) => {
  assert(c, why);
  n++;
};

/* ---- 1. source has not drifted from what this file assumes ---- */
const validatorSrc = fs.readFileSync(path.join(apiDir, "src/validators/AddonValidator.ts"), "utf8");
ok(validatorSrc.includes('.pattern(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/)'), "AddonValidator.ts's addon_key pattern has changed - the schema below no longer matches source");
ok(validatorSrc.includes('.valid("seat", "number", "brand", "device", "account", "GB")'), "AddonValidator.ts's per enum has changed");
ok(validatorSrc.includes('.valid("INCLUDED", "ADD_ON", "NOT_AVAILABLE")'), "AddonValidator.ts's override state enum has changed");
ok(validatorSrc.includes('.valid("A", "D")'), "AddonValidator.ts's status enum has changed");

/* ---- 2. the real schema, copied verbatim from source ---- */
const planOverrideSchema = Joi.object({
  plan_uuid: Joi.string().uuid().required(),
  state: Joi.string().valid("INCLUDED", "ADD_ON", "NOT_AVAILABLE").required(),
  override_price: Joi.number().min(0).allow(null).optional(),
});

const addonUpsertValidation = Joi.object()
  .options({ abortEarly: false })
  .keys({
    uuid: Joi.string().uuid().optional(),
    addon_key: Joi.string()
      .trim()
      .lowercase()
      .pattern(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/)
      .required(),
    name: Joi.string().trim().min(3).max(120).required(),
    price: Joi.number().min(0).required(),
    setup_fee: Joi.number().min(0).default(0),
    per: Joi.string().valid("seat", "number", "brand", "device", "account", "GB").required(),
    max_qty: Joi.number().integer().min(0).max(100000).default(0),
    purchasable: Joi.boolean().default(true),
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

const validate = (payload) => addonUpsertValidation.validate(payload, { abortEarly: false }).error;

const validBase = { addon_key: "international-plus", name: "International Plus", price: 20, per: "seat", purchasable: true };

/* ---- accepted ---- */
ok(!validate(validBase), "a well-formed add-on must be accepted");
ok(!validate({ ...validBase, purchasable: false, reason: "Sold elsewhere." }), "purchasable:false with a reason must be accepted");
ok(!validate({ ...validBase, plan_overrides: [{ plan_uuid: "11111111-1111-1111-1111-111111111111", state: "INCLUDED" }] }), "a valid plan override must be accepted");
ok(!validate({ ...validBase, grants: { intl_pool_minutes: 2000 } }), "a numeric grants map must be accepted");

/* ---- rejected: the things this validator exists to stop ---- */
const rejectedCases = [
  ["purchasable:false with no reason", { ...validBase, purchasable: false }],
  ["a negative price", { ...validBase, price: -5 }],
  ["an out-of-enum per", { ...validBase, per: "century" }],
  ["a SQL-flavoured addon_key", { ...validBase, addon_key: "x'; DROP TABLE addon_catalogue;--" }],
  ["an addon_key with spaces", { ...validBase, addon_key: "international plus" }],
  ["an addon_key starting with a hyphen", { ...validBase, addon_key: "-international" }],
  ["an addon_key that is one character", { ...validBase, addon_key: "x" }],
  ["an out-of-enum status", { ...validBase, status: "ARCHIVED" }],
  ["a plan_overrides entry with a bad state", { ...validBase, plan_overrides: [{ plan_uuid: "11111111-1111-1111-1111-111111111111", state: "FREE_FOREVER" }] }],
  ["a plan_overrides entry with a non-UUID plan_uuid", { ...validBase, plan_overrides: [{ plan_uuid: "1", state: "INCLUDED" }] }],
  ["a plan_overrides entry as a bare string instead of an object", { ...validBase, plan_overrides: ["11111111-1111-1111-1111-111111111111"] }],
  ["grants with a non-numeric value", { ...validBase, grants: { intl_pool_minutes: "unlimited" } }],
  ["missing name", { addon_key: "x-y-z", price: 5, per: "seat" }],
  ["missing per", { addon_key: "x-y-z", name: "X", price: 5 }],
];
for (const [label, payload] of rejectedCases) {
  ok(validate(payload), `${label} must be rejected`);
}

/* ---- negative control: prove the addon_key rejection is doing real work,
   not just rejecting everything. A schema with the pattern rule removed
   must accept the same SQL-flavoured key the real schema rejects. ---- */
const weakenedSchema = addonUpsertValidation.keys({ addon_key: Joi.string().trim().lowercase().required() });
const attack = { ...validBase, addon_key: "x'; DROP TABLE addon_catalogue;--" };
ok(validate(attack), "sanity: the real schema must still reject the SQL-flavoured key");
ok(!weakenedSchema.validate(attack, { abortEarly: false }).error, "negative control: a schema without the addon_key pattern must accept it - proves the real rejection above comes from that specific rule");

console.log(`${n} assertions passed`);
