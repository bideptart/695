"use strict";
/* Stripe test / live modes, per company: the decisions only. No database, no
 * network. docs/STRIPE-MODES.md (version 2) is the specification.
 *
 *   keyFacts           what a key is: publishable / secret / restricted / webhook
 *                      secret, test or live, and the account part it carries
 *   checkSet           whether a key set for a mode can be saved, and why not
 *   mergeSet           what a save leaves stored (a field left out keeps its value)
 *   resolveMode        which mode a request is in
 *   pickSet            which keys a request gets
 *   inFlight           which of a customer's Stripe objects are money still moving
 *   switchWarnings     what a company loses sight of in the other mode
 *   maskSet            a set as the back office may see it: never a secret
 *
 * Installed into default-api's dist/ as helpers/stripeModes.js by
 * server/services-104/apply-stripe-modes.sh. Marker: MCM_STRIPE_MODES_V2.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const MODES = ["test", "live"];
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const isMode = (value) => MODES.includes(text(value).toLowerCase());
const normalMode = (value) => (isMode(value) ? text(value).toLowerCase() : null);
const otherMode = (mode) => (mode === "test" ? "live" : mode === "live" ? "test" : null);

/**
 * What a key is.
 *   pk_test_51AbC...  -> { kind: "publishable", mode: "test", account: "51AbC..." (16 chars) }
 *   sk_live_...       -> secret, rk_live_... -> restricted, whsec_... -> webhook (no mode, no account)
 * The account part is the 16 characters after the mode prefix: a publishable
 * and a secret key of the same Stripe account share it.
 */
const keyFacts = (value) => {
    const key = text(value);
    const match = /^(pk|sk|rk)_(test|live)_([0-9A-Za-z]+)$/.exec(key);
    if (match) {
        const kind = match[1] === "pk" ? "publishable" : match[1] === "sk" ? "secret" : "restricted";
        return { kind, mode: match[2], account: match[3].slice(0, 16) };
    }
    if (/^whsec_[0-9A-Za-z]+$/.test(key))
        return { kind: "webhook", mode: null, account: null };
    return { kind: null, mode: null, account: null };
};

const looksLikeUrl = (value) => /^(https?:)?\/\//i.test(text(value)) || /^[\w-]+(\.[\w-]+)+\//.test(text(value));

const MODE_WORD = { test: "test", live: "live" };

/** Why one field cannot be right for this mode, or "". */
const fieldProblem = (mode, field, value) => {
    const v = text(value);
    if (!v)
        return "";
    if (looksLikeUrl(v)) {
        return field === "webhook_secret"
            ? "That is a web address. The webhook signing secret starts with whsec_ and is shown on the webhook endpoint's page in Stripe (Reveal)."
            : "That is a web address, not a key.";
    }
    const facts = keyFacts(v);
    if (field === "publish_key") {
        if (facts.kind !== "publishable")
            return `A publishable key starts with pk_${mode}_.`;
        if (facts.mode !== mode)
            return `That is a ${MODE_WORD[facts.mode]} key. The ${mode} set needs pk_${mode}_.`;
    }
    if (field === "secret_key") {
        if (facts.kind !== "secret" && facts.kind !== "restricted")
            return `A secret key starts with sk_${mode}_ (or a restricted key with rk_${mode}_).`;
        if (facts.mode !== mode)
            return `That is a ${MODE_WORD[facts.mode]} key. The ${mode} set needs sk_${mode}_ or rk_${mode}_.`;
    }
    if (field === "webhook_secret" && facts.kind !== "webhook")
        return "A webhook signing secret starts with whsec_.";
    if (field === "account_name" && v.length > 120)
        return "The account name is too long.";
    return "";
};

const FIELDS = ["account_name", "publish_key", "secret_key", "webhook_secret"];
const REQUIRED = ["publish_key", "secret_key", "webhook_secret"];
const WORDS = {
    publish_key: "the publishable key",
    secret_key: "the secret key",
    webhook_secret: "the webhook signing secret",
};

/**
 * What a save leaves stored, and why it cannot be saved.
 *   stored    the mode's set as stored, decrypted ({} when none)
 *   incoming  what was sent; a field left out or empty keeps the stored value
 * Answers { problems, next, changed }.
 */
const mergeSet = (mode, stored, incoming) => {
    const was = stored && typeof stored === "object" ? stored : {};
    const sent = incoming && typeof incoming === "object" ? incoming : {};
    const problems = {};
    const next = {};
    const changed = [];
    for (const field of FIELDS) {
        const value = text(sent[field]);
        const why = fieldProblem(mode, field, value);
        if (why)
            problems[field] = why;
        if (value && !why && value !== text(was[field]))
            changed.push(field);
        next[field] = value && !why ? value : text(was[field]);
    }
    for (const field of REQUIRED) {
        if (!problems[field] && !next[field])
            problems[field] = `The ${mode} set needs ${WORDS[field]}.`;
    }
    if (!problems.publish_key && !problems.secret_key && next.publish_key && next.secret_key) {
        const pk = keyFacts(next.publish_key);
        const sk = keyFacts(next.secret_key);
        if (pk.account && sk.account && pk.account !== sk.account)
            problems.secret_key = "The publishable and secret keys come from different Stripe accounts. Copy both from the same account's API keys page.";
    }
    return { problems, next, changed };
};

/** Whether a stored set is complete for its mode (all three keys, right prefixes, one account). */
const setComplete = (mode, set) => {
    if (!set || typeof set !== "object")
        return false;
    const { problems } = mergeSet(mode, set, {});
    return Object.keys(problems).length === 0;
};

/** Whether a key (pk_/sk_/rk_) was issued for this account ID (acct_...). */
const accountMatchesKey = (accountId, key) => {
    const part = keyFacts(key).account;
    const id = text(accountId).replace(/^acct_1/, "");
    if (!part || !id)
        return false;
    return part.length >= 16 && id.length >= 14 && part.slice(2, 16) === id.slice(0, 14);
};

/**
 * What Stripe's GET /v1/account answered, checked against the set.
 *   status, body   the answer (status 0: not reached)
 */
const readAccountCheck = (mode, set, { status, body, reachError }) => {
    if (!status)
        return { ok: false, problem: `Stripe could not be reached: ${text(reachError) || "no answer"}. Nothing was saved.` };
    if (status === 401)
        return { ok: false, problem: "Stripe refused the secret key. Copy it again from the API keys page, or roll it there." };
    if (status === 403)
        return { ok: false, problem: "Stripe says this key may not read the account. A restricted key needs read access to Account (or use the secret key)." };
    if (status < 200 || status >= 300)
        return { ok: false, problem: `Stripe answered ${status}. Nothing was saved.` };
    const accountId = text(body && body.id);
    if (!accountId)
        return { ok: false, problem: "Stripe's answer named no account." };
    /* A key of account acct_1GQYpr... carries "51GQYpr..." after its mode
       prefix: the account ID without "acct_1", behind two digits. */
    if (!accountMatchesKey(accountId, set.publish_key))
        return { ok: false, problem: `The secret key belongs to ${accountId}, which is not the account of the publishable key.`, account_id: accountId };
    return { ok: true, problem: "", account_id: accountId, account_name: text(body && (body.settings && body.settings.dashboard && body.settings.dashboard.display_name || body.business_profile && body.business_profile.name)) };
};

/**
 * Which mode a request is in.
 *   eventMode    the webhook event's own mode (livemode), when handling one
 *   companyMode  companies.stripe_mode
 *   defaultMode  website_settings.stripe_default_mode
 *   activePublishKey  website_settings.stripe_publish_key (when no default is set)
 */
const resolveMode = ({ eventMode, companyMode, defaultMode, activePublishKey }) =>
    normalMode(eventMode) || normalMode(companyMode) || normalMode(defaultMode) || keyFacts(activePublishKey).mode || null;

/**
 * The keys a request gets.
 *   mode    resolveMode(...)
 *   sets    { test, live } decrypted sets, or null
 *   active  the four active columns, decrypted
 * The mode's own saved set; failing that the active columns, but only when
 * they are of that mode; failing that nothing - never the other mode's keys.
 */
const pickSet = ({ mode, sets, active }) => {
    const empty = { stripe_account_name: "", stripe_publish_key: "", stripe_secret_key: "", stripe_webhook_secret: "" };
    const asActive = (set) => ({
        stripe_account_name: text(set.account_name),
        stripe_publish_key: text(set.publish_key),
        stripe_secret_key: text(set.secret_key),
        stripe_webhook_secret: text(set.webhook_secret),
    });
    const activeSet = {
        stripe_account_name: text(active && active.stripe_account_name),
        stripe_publish_key: text(active && active.stripe_publish_key),
        stripe_secret_key: text(active && active.stripe_secret_key),
        stripe_webhook_secret: text(active && active.stripe_webhook_secret),
    };
    if (!mode)
        return activeSet;
    const own = sets && sets[mode];
    if (own && text(own.secret_key))
        return asActive(own);
    const activeMode = keyFacts(activeSet.stripe_publish_key).mode || keyFacts(activeSet.stripe_secret_key).mode;
    if (!activeMode || activeMode === mode)
        return activeSet;
    return empty;
};

/** Of a customer's PaymentIntents and Checkout sessions, the ones where money is still moving. */
const inFlight = ({ paymentIntents, sessions }) => {
    const moving = ["processing", "requires_action", "requires_capture", "requires_confirmation"];
    const out = [];
    for (const intent of Array.isArray(paymentIntents) ? paymentIntents : []) {
        if (intent && moving.includes(text(intent.status)))
            out.push({ kind: "payment", id: text(intent.id), status: text(intent.status), amount: intent.amount, currency: text(intent.currency) });
    }
    for (const session of Array.isArray(sessions) ? sessions : []) {
        if (session && text(session.status) === "open")
            out.push({ kind: "checkout", id: text(session.id), status: "open" });
    }
    return out;
};

const IN_FLIGHT_WORDS = {
    processing: "a payment Stripe is still processing",
    requires_action: "a payment waiting for the customer to authenticate",
    requires_capture: "a payment authorised and not yet captured (a number purchase being set up)",
    requires_confirmation: "a payment not yet confirmed",
    open: "an open payment link",
};

/** Why a company cannot be switched now, in words, or "". */
const inFlightWords = (moving) => {
    if (!moving || !moving.length)
        return "";
    const first = moving[0];
    const what = IN_FLIGHT_WORDS[first.status] || "a payment in progress";
    return `Stripe reports ${what}${moving.length > 1 ? ` and ${moving.length - 1} more` : ""}. Switch once it has finished.`;
};

/**
 * What a company should be warned of before it is switched.
 *   facts  { cardsInTarget, autoRechargeUsers, extraStorageGb, customerInTarget }
 */
const switchWarnings = (to, facts) => {
    const f = facts || {};
    const warnings = [];
    const noCard = !(Number(f.cardsInTarget) > 0);
    if (noCard && Number(f.autoRechargeUsers) > 0) {
        warnings.push({
            code: "auto_recharge_without_card",
            text: `Automatic top-up is on, and the company has no card in ${to} mode. Top-ups will fail, with an alert, until a card is added in ${to} mode.`,
        });
    }
    if (noCard && Number(f.extraStorageGb) > 0) {
        warnings.push({
            code: "extra_storage_without_card",
            text: `The company pays for ${f.extraStorageGb} GB of extra storage and has no card in ${to} mode. If no card is added, the storage job removes the extra storage 7 days after its renewal date.`,
            needsConsent: true,
        });
    }
    if (noCard && !warnings.length) {
        warnings.push({ code: "no_card", text: `The company has no card in ${to} mode yet; it will be asked for one at its next payment.` });
    }
    return warnings;
};

const lastChars = (value, count) => {
    const v = text(value);
    return v ? v.slice(-count) : "";
};

/** A stored set as the back office may see it. */
const maskSet = (mode, set) => {
    const s = set && typeof set === "object" ? set : {};
    const pk = keyFacts(s.publish_key);
    const sk = keyFacts(s.secret_key);
    return {
        mode,
        complete: setComplete(mode, s),
        account_name: text(s.account_name),
        account_id: text(s.account_id),
        publish_key: s.publish_key ? { set: true, prefix: pk.kind ? `pk_${pk.mode}_` : "", last4: lastChars(s.publish_key, 4) } : { set: false },
        secret_key: s.secret_key ? { set: true, kind: sk.kind, prefix: sk.kind ? `${sk.kind === "restricted" ? "rk" : "sk"}_${sk.mode}_` : "", last4: lastChars(s.secret_key, 4) } : { set: false },
        webhook_secret: s.webhook_secret ? { set: true, last4: lastChars(s.webhook_secret, 4) } : { set: false },
        saved_at: text(s.saved_at) || null,
        saved_by: text(s.saved_by) || null,
        checked_at: text(s.checked_at) || null,
    };
};

module.exports = {
    MARKER: "MCM_STRIPE_MODES_V2",
    MODES,
    normalMode,
    otherMode,
    keyFacts,
    fieldProblem,
    mergeSet,
    setComplete,
    readAccountCheck,
    accountMatchesKey,
    resolveMode,
    pickSet,
    inFlight,
    inFlightWords,
    switchWarnings,
    maskSet,
};
