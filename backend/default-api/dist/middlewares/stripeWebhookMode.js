"use strict";
/* In front of POST /api/payment/webhook/payment-status.
 *
 * Reads `livemode` from the event and runs the handler in that mode
 * (helpers/stripeModeContext): getStripeDetails then hands it that mode's keys,
 * so the signature is checked against that mode's signing secret and every
 * Stripe call made while handling the event goes to the mode the event came
 * from. A forged `livemode` gains nothing: it only chooses which secret the
 * signature must match.
 *
 * Loading this file also puts a guard on the companies table: while an event
 * of one mode is handled, writing its customer into `stripe_token` of a company
 * now in the OTHER mode would put the wrong mode's customer back. Such a write
 * goes to stripe_customer_<event mode> instead, and is logged.
 *
 * Marker: MCM_STRIPE_MODES_V2.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const context = require("../helpers/stripeModeContext");

const modeOfEvent = (request) => {
    try {
        const raw = request.rawBody !== undefined && request.rawBody !== null ? request.rawBody : request.body;
        let event = raw;
        if (Buffer.isBuffer(raw))
            event = JSON.parse(raw.toString("utf8"));
        else if (typeof raw === "string")
            event = JSON.parse(raw);
        if (event && typeof event.livemode === "boolean")
            return event.livemode ? "live" : "test";
    }
    catch (error) {
        /* unreadable: the handler says so */
    }
    return null;
};

const stripeWebhookMode = (request, response, next) => context.run(modeOfEvent(request), () => next());

/* --- the guard on companies.stripe_token ------------------------------------------------- */
const text = (value) => String(value === null || value === undefined ? "" : value).trim();

const redirect = async (companyUuid, value, mode) => {
    const store = require("../helpers/stripeModeStore");
    const db = require("../config/database").sequelize;
    const rows = await db.query(
        "SELECT c.uuid, c.stripe_mode, w.stripe_default_mode, w.stripe_publish_key FROM companies c LEFT JOIN website_settings w ON w.uuid = c.website_uuid WHERE c.uuid = ? LIMIT 1",
        { replacements: [companyUuid], type: require("sequelize").QueryTypes.SELECT },
    );
    const row = rows[0];
    if (!row)
        return false;
    const now = store.effectiveMode(row);
    if (!now || now === mode)
        return false;
    await db.query(`UPDATE companies SET stripe_customer_${mode === "live" ? "live" : "test"} = ? WHERE uuid = ?`, { replacements: [value, companyUuid] });
    console.warn(`[stripe-modes] a ${mode} event's customer was kept as stripe_customer_${mode} for company ${companyUuid}, which is now in ${now} mode`);
    return true;
};

/* The company an update is for: Sequelize wraps the caller's where in an AND
   (for the soft-delete filter) before the hook sees it. Only an update of ONE
   company, named by uuid, is redirected. */
const uuidOf = (where) => {
    if (!where || typeof where !== "object")
        return null;
    if (typeof where.uuid === "string")
        return where.uuid;
    for (const key of Object.getOwnPropertySymbols(where)) {
        const part = where[key];
        for (const item of Array.isArray(part) ? part : [part]) {
            const found = uuidOf(item);
            if (found)
                return found;
        }
    }
    return null;
};

const registerGuard = () => {
    let Company;
    try {
        Company = __importDefault(require("../models/Company")).default;
    }
    catch (error) {
        return;
    }
    if (!Company || Company.__mcmStripeModesGuard)
        return;
    Company.__mcmStripeModesGuard = true;
    Company.addHook("beforeBulkUpdate", "mcmStripeModesGuard", async (options) => {
        const mode = context.current();
        const attributes = options && options.attributes;
        if (!mode || !attributes || !("stripe_token" in attributes))
            return;
        const value = text(attributes.stripe_token);
        const uuid = uuidOf(options.where);
        if (!value || !uuid)
            return;
        if (await redirect(uuid, value, mode)) {
            delete attributes.stripe_token;
            if (Array.isArray(options.fields))
                options.fields = options.fields.filter((field) => field !== "stripe_token");
        }
    });
    Company.addHook("beforeUpdate", "mcmStripeModesGuard", async (instance, options) => {
        const mode = context.current();
        if (!mode || !instance || typeof instance.changed !== "function" || !instance.changed("stripe_token"))
            return;
        const value = text(instance.get("stripe_token"));
        if (!value || !instance.get("uuid"))
            return;
        if (await redirect(instance.get("uuid"), value, mode)) {
            instance.set("stripe_token", instance.previous("stripe_token"));
            if (options && Array.isArray(options.fields))
                options.fields = options.fields.filter((field) => field !== "stripe_token");
        }
    });
};
registerGuard();

exports.stripeWebhookMode = stripeWebhookMode;
exports.registerGuard = registerGuard;
exports.default = stripeWebhookMode;
