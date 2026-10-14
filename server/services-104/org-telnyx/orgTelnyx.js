"use strict";
/* What an organisation's fax (Telnyx) settings are, and what a save may change.
 *
 * The decisions only: no database, no network. OrgTelnyxController does the
 * reads and writes; these say what is valid, what a save leaves as it was, and
 * what the super admin is told.
 *
 * An organisation's fax needs two values, kept in website_settings.telnyx_details:
 *
 *   telnyx_api_key            the Telnyx API v2 key ("KEY..."), stored encrypted
 *   telnyx_fax_connection_id  the Fax Application ID (digits), plain
 *
 * and one more for the inbound side:
 *
 *   telnyx_public_key         the account's webhook public key (Ed25519, the
 *                             base64 text Telnyx shows, or a PEM). Not a secret.
 *                             Fax webhooks are accepted when they verify against
 *                             this key OR the server's TELNYX_PUBLIC_KEY.
 *
 * A SAVE CHANGES ONLY WHAT IS SENT. A field left out, or sent empty, keeps what
 * is stored - so the Fax Application ID can be changed without typing the API
 * key again. The public key alone can be removed, with clear_public_key: true.
 * After the save both fax values must be there; a save that would leave either
 * missing is refused.
 *
 * Compiled-style CommonJS for default-api's dist/ (installed by
 * server/services-104/apply-org-telnyx.sh). Marker: MCM_ORG_TELNYX_V1.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const crypto = require("crypto");

/* An Ed25519 public key is 32 raw bytes; this DER prefix says so. The same
   bytes TelnyxWebhookVerifier uses, so a key accepted here is a key it can use. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const looksLikeUrl = (value) => /^(https?:)?\/\//i.test(value) || /^[\w-]+(\.[\w-]+)+\//.test(value);

/** Why an API key cannot be right, or "" when it can. */
const apiKeyProblem = (value) => {
    const key = text(value);
    if (!key)
        return "";
    if (looksLikeUrl(key))
        return "That is a web address, not an API key. The key is under Account settings > Keys & Credentials > API Keys in the Telnyx portal.";
    if (/\s/.test(key))
        return "An API key has no spaces in it.";
    if (!/^KEY[0-9A-Za-z_\-]{20,}$/.test(key))
        return "A Telnyx API v2 key starts with KEY and is about 58 characters long. API v1 keys and v1 user names are not used for fax.";
    return "";
};

/** Why a Fax Application ID cannot be right, or "" when it can. */
const connectionIdProblem = (value) => {
    const id = text(value);
    if (!id)
        return "";
    if (looksLikeUrl(id))
        return "That is a web address. The Fax Application ID is the number shown for the app under Voice > Programmable Fax in the Telnyx portal.";
    if (!/^\d{6,32}$/.test(id))
        return "A Fax Application ID is digits only (Telnyx shows about 19).";
    return "";
};

/** The key object for a public key as the webhook check would build it, or null. */
const publicKeyObject = (value) => {
    const key = text(value);
    if (!key)
        return null;
    try {
        if (key.includes("BEGIN PUBLIC KEY"))
            return crypto.createPublicKey(key);
        if (!/^[A-Za-z0-9+/=_-]+$/.test(key))
            return null;
        const raw = Buffer.from(key, "base64");
        if (raw.length !== 32)
            return null;
        return crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, raw]), format: "der", type: "spki" });
    }
    catch (error) {
        return null;
    }
};

/** Why a webhook public key cannot be right, or "" when it can. */
const publicKeyProblem = (value) => {
    const key = text(value);
    if (!key)
        return "";
    if (looksLikeUrl(key))
        return "That is a web address. The public key is under Account settings > Keys & Credentials > Public Key in the Telnyx portal.";
    if (/^KEY/.test(key))
        return "That is an API key. The webhook public key is a different value: Account settings > Keys & Credentials > Public Key.";
    const object = publicKeyObject(key);
    if (!object || object.asymmetricKeyType !== "ed25519")
        return "That is not a Telnyx webhook public key: it should be the 44-character text Telnyx shows (32 bytes in base64), or a PEM block.";
    return "";
};

/**
 * What a save leaves stored.
 *
 *   stored    the telnyx_details object as it is now (API key encrypted)
 *   incoming  what was sent: { telnyx_api_key?, telnyx_fax_connection_id?, telnyx_public_key?, clear_public_key? }
 *
 * Answers { problems: { field: why }, next: { ...without the API key encrypted },
 * changed: [field], apiKeyPlain: string|null } - apiKeyPlain is the new key
 * to encrypt, or null to keep the stored (encrypted) one.
 */
const mergeSave = (stored, incoming) => {
    const was = stored && typeof stored === "object" ? stored : {};
    const sent = incoming && typeof incoming === "object" ? incoming : {};
    const problems = {};
    const changed = [];
    const apiKey = text(sent.telnyx_api_key);
    const connectionId = text(sent.telnyx_fax_connection_id);
    const publicKey = text(sent.telnyx_public_key);
    const clearPublic = sent.clear_public_key === true;

    const apiWhy = apiKeyProblem(apiKey);
    if (apiWhy)
        problems.telnyx_api_key = apiWhy;
    const idWhy = connectionIdProblem(connectionId);
    if (idWhy)
        problems.telnyx_fax_connection_id = idWhy;
    const publicWhy = publicKeyProblem(publicKey);
    if (publicWhy)
        problems.telnyx_public_key = publicWhy;
    if (clearPublic && publicKey)
        problems.telnyx_public_key = "Send a new public key or ask to remove it, not both.";

    const next = Object.assign({}, was);
    if (apiKey && !apiWhy)
        changed.push("telnyx_api_key");
    if (connectionId && !idWhy && connectionId !== text(was.telnyx_fax_connection_id)) {
        next.telnyx_fax_connection_id = connectionId;
        changed.push("telnyx_fax_connection_id");
    }
    if (publicKey && !publicWhy && publicKey !== text(was.telnyx_public_key)) {
        next.telnyx_public_key = publicKey;
        changed.push("telnyx_public_key");
    }
    if (clearPublic && !publicKey && text(was.telnyx_public_key)) {
        delete next.telnyx_public_key;
        changed.push("telnyx_public_key");
    }

    const willHaveKey = Boolean(apiKey) || Boolean(text(was.telnyx_api_key));
    const willHaveId = Boolean(text(next.telnyx_fax_connection_id));
    if (!problems.telnyx_api_key && !willHaveKey)
        problems.telnyx_api_key = "Fax needs the Telnyx API key.";
    if (!problems.telnyx_fax_connection_id && !willHaveId)
        problems.telnyx_fax_connection_id = "Fax needs the Fax Application ID.";

    return { problems, next, changed, apiKeyPlain: apiKey && !apiWhy ? apiKey : null };
};

/** The two addresses the Telnyx fax application must send its events to. */
const webhookUrls = (apiUrl) => {
    const base = text(apiUrl).replace(/\/+$/, "");
    if (!/^https:\/\/[^\s/]+/i.test(base))
        return null;
    return {
        inbound: `${base}/api/fax/webhook/inbound`,
        failover: `${base}/api/fax/webhook/failover`,
        /* Older addresses that are still answered, but only keep a copy of
           the event: a fax sent there is never delivered to anyone. */
        legacy: [`${base}/api/v1/webhook/fax`, `${base}/api/v1/webhook/fax-failover`],
    };
};

const lastChars = (value, count) => {
    const v = text(value);
    return v ? v.slice(-count) : "";
};

/**
 * What the super admin is shown about an organisation's fax settings. Never a
 * secret: the API key as "set" and its last four characters only.
 *
 *   details        telnyx_details as stored
 *   apiKeyPlain    the decrypted API key, or "" when it could not be read
 *   env            { TELNYX_PUBLIC_KEY, TELNYX_WEBHOOK_MODE }
 *   apiUrl         the organisation's api_url
 */
const statusOf = ({ details, apiKeyPlain, env, apiUrl }) => {
    const stored = details && typeof details === "object" ? details : {};
    const encrypted = text(stored.telnyx_api_key);
    const plain = text(apiKeyPlain);
    const serverKey = text(env && env.TELNYX_PUBLIC_KEY);
    const orgKey = text(stored.telnyx_public_key);
    const mode = text(env && env.TELNYX_WEBHOOK_MODE).toLowerCase() === "enforce" ? "enforce" : "observe";
    const urls = webhookUrls(apiUrl);
    const missing = [];
    if (!encrypted)
        missing.push("telnyx_api_key");
    if (!text(stored.telnyx_fax_connection_id))
        missing.push("telnyx_fax_connection_id");
    if (!orgKey && !serverKey)
        missing.push("telnyx_public_key");
    return {
        api_key: {
            set: Boolean(encrypted),
            readable: Boolean(encrypted) ? Boolean(plain) : null,
            last4: lastChars(plain, 4),
            looks_right: plain ? !apiKeyProblem(plain) : null,
        },
        fax_connection_id: text(stored.telnyx_fax_connection_id),
        public_key: {
            organisation: orgKey ? { set: true, last6: lastChars(orgKey, 6), valid: !publicKeyProblem(orgKey) } : { set: false },
            server: serverKey ? { set: true, last6: lastChars(serverKey, 6), valid: !publicKeyProblem(serverKey) } : { set: false },
            same_as_server: Boolean(orgKey && serverKey && orgKey === serverKey),
        },
        webhook_mode: mode,
        webhook_urls: urls,
        ready: missing.length === 0,
        missing,
    };
};

/**
 * What the Telnyx answer for the Fax Application says, against what it should be.
 *
 *   status   the HTTP status Telnyx answered with (0 when it could not be reached)
 *   body     the JSON it answered with
 *   expected webhookUrls(...) or null
 */
const readCheck = ({ status, body, expected, reachError }) => {
    if (!status) {
        return { reached: false, key_ok: null, app_found: null, problem: `Telnyx could not be reached: ${text(reachError) || "no answer"}.` };
    }
    if (status === 401 || status === 403) {
        return { reached: true, key_ok: false, app_found: null, problem: "Telnyx refused the API key. Make a new key in the Telnyx portal and save it here." };
    }
    if (status === 404) {
        return { reached: true, key_ok: true, app_found: false, problem: "The key works, but this Telnyx account has no Fax Application with that ID." };
    }
    if (status < 200 || status >= 300) {
        return { reached: true, key_ok: null, app_found: null, problem: `Telnyx answered ${status}.` };
    }
    const app = (body && body.data) || {};
    const inbound = text(app.webhook_event_url);
    const failover = text(app.webhook_event_failover_url);
    const result = {
        reached: true,
        key_ok: true,
        app_found: true,
        app_name: text(app.application_name),
        active: app.active === undefined ? null : Boolean(app.active),
        webhook_event_url: inbound,
        webhook_event_failover_url: failover,
        inbound_url_ok: expected ? inbound === expected.inbound : null,
        failover_url_ok: expected ? (failover === "" ? null : failover === expected.failover) : null,
        problem: "",
    };
    if (expected && expected.legacy && expected.legacy.includes(inbound)) {
        result.problem = `The Fax Application sends its events to the old address ${inbound}, which only keeps a copy: no fax is delivered. Change it to ${expected.inbound}.`;
    }
    else if (expected && inbound !== expected.inbound) {
        result.problem = inbound
            ? `The Fax Application sends its events to ${inbound}. It should be ${expected.inbound}, or no fax reaches this platform.`
            : `The Fax Application has no webhook URL. Set it to ${expected.inbound}.`;
    }
    else if (result.active === false) {
        result.problem = "The Fax Application is switched off in Telnyx.";
    }
    return result;
};

/** Every distinct webhook public key to try: the server's first, then each organisation's. */
const candidateKeys = (serverKey, organisationKeys) => {
    const seen = new Set();
    const keys = [];
    for (const value of [serverKey].concat(organisationKeys || [])) {
        const key = text(value);
        if (key && !seen.has(key)) {
            seen.add(key);
            keys.push(key);
        }
    }
    return keys;
};

module.exports = {
    MARKER: "MCM_ORG_TELNYX_V1",
    apiKeyProblem,
    connectionIdProblem,
    publicKeyProblem,
    mergeSave,
    webhookUrls,
    statusOf,
    readCheck,
    candidateKeys,
};
