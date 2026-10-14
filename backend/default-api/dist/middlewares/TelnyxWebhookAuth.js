"use strict";
/* The gate in front of the fax webhooks.
 *
 * Rolls out in two steps on purpose, because switching an unchecked endpoint to
 * checked in one move risks the opposite failure - every genuine inbound fax
 * rejected because a key was not configured, which nobody notices until a
 * customer asks where their fax went.
 *
 *   TELNYX_WEBHOOK_MODE=observe  (default) - verify, log the verdict, let the
 *       request through either way. Installing this changes no behaviour. Watch
 *       for `verified` in the log; a run of them proves the key and the raw
 *       body are both wired up.
 *
 *   TELNYX_WEBHOOK_MODE=enforce - reject anything that does not verify,
 *       INCLUDING a missing key. That is what enforce means, and it is why the
 *       observe period is not optional: flip only once the log has been showing
 *       `verified` for real inbound traffic.
 *
 * WHERE THE KEY COMES FROM. `TELNYX_PUBLIC_KEY` in the environment first,
 * because it is one line and needs no migration. Failing that,
 * `telnyx_details.telnyx_public_key` on the website settings row - read
 * DIRECTLY rather than through `CommonHelper.getTelnyxDetails`, which returns
 * only `telnyx_api_key` and `telnyx_fax_connection_id` and would silently drop
 * the key. (The TypeScript draft of this file used that helper and could
 * therefore never have verified anything on this deployment.)
 *
 * Compiled twin of
 * backend-patches/fax-hardening/default-api/src/middlewares/TelnyxWebhookAuth.ts,
 * re-cut for the dist-only server. Keep the two in step.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.telnyxWebhookAuth = void 0;
const Organisation_1 = __importDefault(require("../models/Admin/Organisation"));
const TelnyxWebhookVerifier_1 = require("../helpers/TelnyxWebhookVerifier");

const MODE = () => String(process.env.TELNYX_WEBHOOK_MODE || "observe").trim().toLowerCase() === "enforce"
    ? "enforce"
    : "observe";

/*MCM_ORG_TELNYX_V1*/
/* A webhook burst must not become a burst of identical queries. Short enough
   that setting a key takes effect while somebody is still watching the log -
   and a save in the back office forgets the cache at once (forgetCachedKeys). */
const CACHE_MS = 60000;
let cachedKeys = null;
let cachedAt = 0;
const orgTelnyx_1 = require("../helpers/orgTelnyx");

/* Every public key saved on an organisation, in row order. */
const publicKeysFromDb = () => __awaiter(void 0, void 0, void 0, function* () {
    if (cachedKeys && Date.now() - cachedAt < CACHE_MS)
        return cachedKeys;
    try {
        const rows = yield Organisation_1.default.findAll({ attributes: ["uuid", "telnyx_details"] });
        cachedKeys = rows.map((row) => String(((row === null || row === void 0 ? void 0 : row.telnyx_details) || {}).telnyx_public_key || "").trim()).filter(Boolean);
        cachedAt = Date.now();
        return cachedKeys;
    }
    catch (error) {
        /* The database being away is not a reason to throw out of a webhook.
           The server's key is still tried; the mode decides what failing costs. */
        return [];
    }
});
const forgetCachedKeys = () => { cachedKeys = null; cachedAt = 0; };
exports.forgetCachedKeys = forgetCachedKeys;

const telnyxWebhookAuth = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    const mode = MODE();
    let result;
    try {
        /*MCM_ORG_TELNYX_V1*/
        /* The server's key first, then each organisation's: one that verifies
           is enough. With none at all the verifier says missing_public_key. */
        const keys = orgTelnyx_1.candidateKeys(process.env.TELNYX_PUBLIC_KEY, yield publicKeysFromDb());
        for (const publicKey of (keys.length ? keys : [""])) {
            const attempt = (0, TelnyxWebhookVerifier_1.verifyTelnyxSignature)({
                publicKey,
                signature: request.headers["telnyx-signature-ed25519"],
                timestamp: request.headers["telnyx-timestamp"],
                /* Set by the body parser in app.js. Absent means the raw body was
                   never kept and the check cannot work at all - which the reason
                   code says out loud rather than passing silently. */
                rawBody: request.rawBody,
            });
            if (!result || attempt.valid)
                result = attempt;
            if (attempt.valid)
                break;
        }
    }
    catch (error) {
        /* Belt and braces: the verifier does not throw, but a middleware that
           can 500 a webhook is worse than one that cannot check it. */
        result = { valid: false, reason: "bad_signature" };
    }

    if (result.valid) {
        console.log(`[telnyx-webhook] verified mode=${mode} path=${request.path}`);
        next();
        return;
    }

    console.warn(`[telnyx-webhook] unverified (${result.reason}) mode=${mode} path=${request.path}`);

    if (mode === "enforce") {
        response.status(401).json({ success: false, error: { message: "Invalid webhook signature." } });
        return;
    }

    next();
});
exports.telnyxWebhookAuth = telnyxWebhookAuth;
exports.default = telnyxWebhookAuth;
/*MCM_ORG_TELNYX_CUT 023153d0f5a7*/
