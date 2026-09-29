"use strict";
/* signup-captcha-shared: ONE memoised human check, used by both sign-up routes.
   A Turnstile token verifies with Cloudflare exactly once - a second attempt is
   answered "timeout-or-duplicate" - and the email-first pop-up spends a single
   token on two calls back to back: POST /validator/account (partial body) and
   then POST /send-otp-signup. While each router kept its own private guard the
   second call re-verified a token Cloudflare had already retired, so the pop-up
   answered 400 CAPTCHA_FAILED, minted a fresh token, and spent that one the same
   way. Nobody could get past the first box.
   The memo lives here, in one module, so both routers share it: require() caches
   this file, so the Map below is one Map and the Redis client is one client. Two
   copies of the memo in two modules would be two memos and would fix nothing.
   The first successful verification is remembered (sha256 of the token; Redis
   when it answers, else this process). A missing or refused token still fails,
   and CAPTCHA_SIGNUP still switches the whole thing off.

   HOW LONG the memo counts depends on WHICH route is asking, because the two
   have opposite pressures. /signup and /send-otp-signup need a long window: one
   sign-up presents its token on the code request, the re-send, and then /signup
   after the details, plan and card screens - and refusing it there answers 410
   AFTER a card number has been typed, which is the bug the lead gate exists to
   stop. /validator/account is the opposite: it answers "does this address have
   an account?", so a long window lets one solved Turnstile buy an hour of
   lookups behind the 10/min per-IP limiter. So the lookup route honours the memo
   for CAPTCHA_LOOKUP_TTL_SEC (default 300 = 5 minutes), which covers the pop-up's
   two back-to-back calls many times over, while the sign-up routes keep
   CAPTCHA_SIGNUP_TTL_MIN (default 60). One memo, one row, two max-ages. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.partialBodyCaptchaGuard = exports.signupCaptchaGuard = void 0;
const CaptchaService_shared = require("../services/CaptchaService");
const captcha_crypto = require("crypto");
const CAPTCHA_SIGNUP_WINDOW_MS = Math.max(60, (Number(process.env.CAPTCHA_SIGNUP_TTL_MIN) || 60) * 60) * 1000;
const CAPTCHA_LOOKUP_WINDOW_MS = Math.max(30, Number(process.env.CAPTCHA_LOOKUP_TTL_SEC) || 300) * 1000;
/* The row is kept for the LONGER of the two and each guard applies its own
   max-age, so shortening the lookup window can never shorten the sign-up one. */
const CAPTCHA_MEMO_TTL_SEC = Math.ceil(CAPTCHA_SIGNUP_WINDOW_MS / 1000);
const captchaMemoLocal = new Map();
let captchaMemoRedis = null;
const captchaMemoStore = () => {
    if (captchaMemoRedis !== null)
        return captchaMemoRedis;
    try {
        const Redis = require("ioredis");
        const client = new Redis({
            host: process.env.REDIS_HOST || "127.0.0.1",
            port: Number(process.env.REDIS_PORT) || 6379,
            password: process.env.REDIS_PASSWORD || undefined,
            lazyConnect: true,
            enableOfflineQueue: false,
            maxRetriesPerRequest: 1,
        });
        client.on("error", (e) => console.error("[signupCaptchaGuard] redis:", e === null || e === void 0 ? void 0 : e.message));
        client.connect().catch(() => undefined);
        captchaMemoRedis = client;
    }
    catch (_a) {
        captchaMemoRedis = false;
    }
    return captchaMemoRedis;
};
const captchaMemoKey = (token) => "signup:captcha:" + captcha_crypto.createHash("sha256").update(token).digest("hex");
/* When this token was FIRST verified with Cloudflare, or 0 if it was not, or if
   we cannot tell.

   captcha-legacy-row-hotfix: a row written "1" is a legacy row from
   patch_default_api_signup_captcha_memo.py, which stored a flag rather than a
   time. This function used to answer Date.now() for those, reasoning that the
   row's own expiry bounded it. That was wrong: the expiry bounds how long the
   ROW lives, not how long the LOOKUP WINDOW counts it fresh. Because freshness
   is `Date.now() - seen <= windowMs`, answering Date.now() made the difference
   0 on every read - perpetually fresh, against every window, for the row's
   whole 60-minute life. The 300s bound on /validator/account, the only thing
   holding the account-existence oracle shut, was not enforced for those rows.

   They are now treated as unknown. A window that cannot be measured must not
   be assumed to be open. The concession was only ever for sign-ups in flight
   across the 19 Sep rollout; every such row expired within 60 minutes of it,
   so nothing is traded away now - and if one somehow appeared, the caller
   re-verifies, is refused for a spent token, and the front-end mints a fresh
   one. A momentary re-press is the right price for keeping the oracle shut. */
const captchaMemoFirstSeen = async (key) => {
    const r = captchaMemoStore();
    if (r) {
        try {
            const raw = await r.get(key);
            if (raw === null || raw === undefined)
                return 0;
            if (raw === "1")
                return 0;
            const at = Number(raw);
            return Number.isFinite(at) && at > 0 ? at : 0;
        }
        catch (_a) { /* fall through to the local map */ }
    }
    return captchaMemoLocal.get(key) || 0;
};
const captchaMemoFresh = async (key, windowMs) => {
    const seen = await captchaMemoFirstSeen(key);
    return seen > 0 && Date.now() - seen <= windowMs;
};
const captchaMemoSet = async (key) => {
    const r = captchaMemoStore();
    if (r) {
        try {
            await r.set(key, String(Date.now()), "EX", CAPTCHA_MEMO_TTL_SEC);
            return;
        }
        catch (_a) { /* fall through */ }
    }
    captchaMemoLocal.set(key, Date.now());
    if (captchaMemoLocal.size > 5000)
        for (const [k, v] of captchaMemoLocal)
            if (Date.now() - v > CAPTCHA_MEMO_TTL_SEC * 1000)
                captchaMemoLocal.delete(k);
};
/* The check itself. Verify once, remember, let the rest of the sign-up pass on
   the memo. Kept private: the two exports below differ only in WHICH bodies
   they ask, never in what "asking" means. */
const verifyOnceThenRemember = async (request, response, next, windowMs) => {
    try {
        const body = request && request.body;
        const token = String((body && body.captchaToken) || "").trim();
        const key = token ? captchaMemoKey(token) : "";
        if (key && (await captchaMemoFresh(key, windowMs)))
            return next();
        await CaptchaService_shared.CaptchaService.validateRequest(body, request);
        if (key)
            await captchaMemoSet(key);
        return next();
    }
    catch (error) {
        return response.status(400).send({ success: false, message: (error === null || error === void 0 ? void 0 : error.message) || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } });
    }
};
/* /signup, /signup-on-trial, /send-otp-signup: every body is asked. */
const signupCaptchaGuard = (request, response, next) => {
    if (String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on")
        return next();
    return verifyOnceThenRemember(request, response, next, CAPTCHA_SIGNUP_WINDOW_MS);
};
exports.signupCaptchaGuard = signupCaptchaGuard;
/* /validator/account: only a PARTIAL body - one carrying no phone - is asked.
   That is the enumeration shape the pop-up sends. A full body is not asked for
   one, which is what keeps the current /sign-up flow working: it sends no
   captchaToken to this route. */
const partialBodyCaptchaGuard = (request, response, next) => {
    const raw = request && request.body && request.body.phone;
    const isPartial = raw === undefined || raw === null || String(raw).trim() === "";
    if (!isPartial || String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on")
        return next();
    return verifyOnceThenRemember(request, response, next, CAPTCHA_LOOKUP_WINDOW_MS);
};
exports.partialBodyCaptchaGuard = partialBodyCaptchaGuard;
