#!/usr/bin/env python3
"""Sign-up captcha, shared: one memoised human check instead of two private copies.

A Cloudflare Turnstile token can be verified with Cloudflare exactly once. Ask a second
time and the answer is "timeout-or-duplicate", whatever the token's own five-minute life
says. patch_default_api_signup_captcha_memo.py already knew that: the signupCaptchaGuard
it put in routers/authRoute.js verifies once and remembers the result (sha256 of the token,
Redis when it answers, else the process) so that the code
request, the re-send and /signup can all present the same token.

patch_default_api_signup_lead_gate.py then put a SECOND guard on routers/validatorRoute.js
- partialBodyCaptchaGuard - and gave it no memo. Its own comment says why: "it lives here
rather than being imported because authRoute keeps its copy private." That is the bug.

The email-first pop-up spends ONE token across two calls, back to back:

  1. POST /api/validator/account {email}  -> partial body -> partialBodyCaptchaGuard
     verifies the token with Cloudflare. The token is now spent. Nothing is written to
     the memo, because this guard does not have one. 200.
  2. POST /api/send-otp-signup, same token, state unchanged -> signupCaptchaGuard ->
     memo miss -> re-verifies a token Cloudflare has already retired -> 400 CAPTCHA_FAILED.

The front-end's error path mints a fresh token and asks the customer to press the button
again, which spends the new token exactly the same way, so it loops. Production has
CAPTCHA_SIGNUP=on and CAPTCHA_BYPASS defaults to false, so there is no escape hatch. This
is not an outage today only because the email-first front-end is not deployed yet; it
breaks the moment it is, at the first box, for everybody.

The fix is one guard in one module, not a third copy:

  1. NEW middlewares/SignupCaptchaGuard.js holds the memo (store/key/has/set) and the
     single check, and exports two guards over it - signupCaptchaGuard, which asks every
     body, and partialBodyCaptchaGuard, which asks only a body with no phone. They differ
     in WHICH bodies they ask, never in what asking means.
  2. routers/authRoute.js drops its private memo and requires that module. The three route
     registrations are untouched: they name a local `signupCaptchaGuard`, and that name is
     still bound, now to the shared export.
  3. routers/validatorRoute.js drops its private guard and requires the same module. Its
     /account line is untouched for the same reason.

require() caches by resolved path, so both routers get the SAME module instance - one Map,
one Redis client, one memo. That is the whole point. An in-process Map defined in two
modules is two memos and fixes nothing, which is exactly the state this patch replaces.

Both earlier markers are deliberately left in the files they belong to: the replacement in
authRoute.js still contains the string "captcha-memo" and validatorRoute.js still contains
"signup-lead-gate", so re-running either of those patches on a box this one has touched
still reports "already patched" instead of re-adding a private copy underneath this one.

Idempotent, anchored, all-or-nothing: every anchor in every file is checked before a\nsingle byte is written, so a drifted anchor leaves the tree exactly as it was. Usage:
    <dist dir>            apply
    <dist dir> --check    report whether every anchor is present, write nothing

--check first, always. THE ANCHORS IN THIS FILE WERE NOT CUT FROM THE LIVE DIST - ssh to
production was blocked when it was written. Anchor A was cut from a 17 Sep 2026 pull of
the live authRoute.js (backend-patches/central-office-policy/voicemail-pin-self-service/
backend/live/authRoute.js), which was confirmed to carry the captcha-memo block verbatim.
Anchor B was cut from the live validatorRoute.js as patch_default_api_signup_lead_gate.py
leaves it - the same bytes apply-lead-gate.sh wrote on 18 Sep. Both are one vintage removed
from whatever is on the box now. Run --check against the live dist before applying and
re-cut anything that does not match. NEVER loosen an anchor to make it match."""
import sys, os, shutil, time

d = sys.argv[1]
CHECK = "--check" in sys.argv[2:]
stamp = time.strftime("%Y%m%d-%H%M%S")
MARK = "signup-captcha-shared"
problems = []


PLAN = []


def patch(rel, edits):
    """edits: list of (old, new). Queued, not applied - see verify()/commit()."""
    PLAN.append(("patch", rel, edits))


def newfile(rel, content):
    """A file this patch owns outright. Queued, not applied."""
    PLAN.append(("new", rel, content))


def verify():
    """Read-only. Every anchor in every file, before a single byte is written."""
    for kind, rel, arg in PLAN:
        p = os.path.join(d, rel)
        if kind == "new":
            if os.path.exists(p):
                if MARK in open(p).read():
                    print("already present: " + rel)
                else:
                    problems.append(rel + ": exists and is NOT ours (no " + MARK + " marker) - refusing to overwrite")
                    print("   NOT OURS: " + rel)
            elif not os.path.isdir(os.path.dirname(p)):
                problems.append(rel + ": directory " + os.path.dirname(p) + " does not exist")
                print("   MISSING DIR: " + os.path.dirname(p))
            else:
                print("   to create: " + rel)
            continue
        if not os.path.exists(p):
            problems.append(rel + ": file not found")
            print("MISSING FILE: " + rel)
            continue
        s = open(p).read()
        if MARK in s:
            print("already patched: " + rel)
            continue
        for i, (old, _new) in enumerate(arg):
            n = s.count(old)
            if n != 1:
                problems.append("%s: anchor %d found %d times (want 1)" % (rel, i + 1, n))
            print("   anchor %d/%d: %s (%s)" % (i + 1, len(arg), "OK" if n == 1 else "NOT FOUND", rel))


def commit():
    """Only ever reached once verify() found nothing wrong."""
    for kind, rel, arg in PLAN:
        p = os.path.join(d, rel)
        if kind == "new":
            if os.path.exists(p):
                print("already present: " + rel)
                continue
            open(p, "w").write(arg)
            print("created: " + rel)
            continue
        s = open(p).read()
        if MARK in s:
            print("already patched: " + rel)
            continue
        for old, new in arg:
            assert s.count(old) == 1, (rel, s.count(old), old[:70])
            s = s.replace(old, new)
        shutil.copy2(p, p + ".bak-" + MARK + "-" + stamp)
        open(p, "w").write(s)
        print("patched: " + rel)


# --- 1. the memo and the single check, in one module both routers can reach ---
MODULE_JS = r'''"use strict";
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

   A row written "1" is a legacy row from patch_default_api_signup_captcha_memo.py,
   which stored a flag rather than a time. An earlier version of this function
   answered Date.now() for those, reasoning that the row's own expiry bounded it.
   That was wrong, and the mistake is worth keeping written down: the row's expiry
   bounds how long the ROW lives, not how long the LOOKUP WINDOW counts it fresh.
   Because freshness is `Date.now() - seen <= windowMs`, answering Date.now() makes
   the difference 0 on every read - perpetually fresh, against every window, for
   the row's whole 60-minute life. The 300s bound on /validator/account, which is
   the only thing holding the account-existence oracle shut, was not enforced for
   those rows at all.

   They are now treated as unknown. A legacy row cannot say when it was first
   verified, and a window that cannot be measured must not be assumed to be open.
   The concession was only ever for sign-ups in flight across the 19 Sep rollout;
   every such row expired within 60 minutes of it, so nothing is now traded away -
   and if one somehow appeared, the caller re-verifies, is refused for a spent
   token, and the front-end mints a fresh one. A momentary re-press is the right
   price for keeping the oracle shut. */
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
'''

newfile("middlewares/SignupCaptchaGuard.js", MODULE_JS)

# --- 2. authRoute.js stops keeping its own memo -----------------------------
# The three routes that name signupCaptchaGuard (/signup, /signup-on-trial and
# /send-otp-signup) are NOT touched: the local name stays bound, to the shared
# export instead of a private closure. "captcha-memo" stays in the text so that
# patch_default_api_signup_captcha_memo.py still sees this file as patched.
patch("routers/authRoute.js", [(
r'''const CaptchaService_signup = require("../services/CaptchaService");
/* captcha-memo: a Turnstile token verifies with Cloudflare exactly once and
   lives 5 minutes, while one sign-up presents it on the code request, the
   re-send and /signup. The first successful verification is remembered
   (sha256 of the token; Redis when it answers, else this process) for
   CAPTCHA_SIGNUP_TTL_MIN minutes (60); a missing or refused token still fails. */
const captcha_crypto = require("crypto");
const CAPTCHA_MEMO_TTL_SEC = Math.max(60, (Number(process.env.CAPTCHA_SIGNUP_TTL_MIN) || 60) * 60);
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
const captchaMemoHas = async (key) => {
    const r = captchaMemoStore();
    if (r) {
        try {
            return (await r.get(key)) === "1";
        }
        catch (_a) { /* fall through to the local map */ }
    }
    const until = captchaMemoLocal.get(key);
    return Boolean(until && until > Date.now());
};
const captchaMemoSet = async (key) => {
    const r = captchaMemoStore();
    if (r) {
        try {
            await r.set(key, "1", "EX", CAPTCHA_MEMO_TTL_SEC);
            return;
        }
        catch (_a) { /* fall through */ }
    }
    captchaMemoLocal.set(key, Date.now() + CAPTCHA_MEMO_TTL_SEC * 1000);
    if (captchaMemoLocal.size > 5000)
        for (const [k, v] of captchaMemoLocal)
            if (v < Date.now())
                captchaMemoLocal.delete(k);
};
const signupCaptchaGuard = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _b;
    if (String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on")
        return next();
    try {
        const token = String(((_b = request.body) === null || _b === void 0 ? void 0 : _b.captchaToken) || "").trim();
        const key = token ? captchaMemoKey(token) : "";
        if (key && (yield captchaMemoHas(key)))
            return next();
        yield CaptchaService_signup.CaptchaService.validateRequest(request.body, request);
        if (key)
            yield captchaMemoSet(key);
        return next();
    }
    catch (error) {
        return response.status(400).send({ success: false, message: (error === null || error === void 0 ? void 0 : error.message) || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } });
    }
});
''',
r'''/* signup-captcha-shared: the captcha-memo guard that used to be defined here
   moved to middlewares/SignupCaptchaGuard.js, unchanged in behaviour, so that
   /validator/account shares this exact memo instead of keeping a second one.
   One Turnstile token, two routes, one verification with Cloudflare. */
const SignupCaptchaGuard_1 = require("../middlewares/SignupCaptchaGuard");
const signupCaptchaGuard = SignupCaptchaGuard_1.signupCaptchaGuard;
''',
)])

# --- 3. validatorRoute.js stops keeping its own memo-less copy ---------------
# The /account line is NOT touched: partialBodyCaptchaGuard is still a local
# name, now bound to the shared export. "signup-lead-gate" stays in the file
# (on the /account line) so that patch is still idempotent too.
patch("routers/validatorRoute.js", [(
r'''/* signup-lead-gate: the human check, on partial bodies only. Same service and
   same CAPTCHA_SIGNUP switch as the guard authRoute puts on /signup; it lives
   here rather than being imported because authRoute keeps its copy private. */
const CaptchaService_leadgate = require("../services/CaptchaService");
const partialBodyCaptchaGuard = (request, response, next) => {
    const raw = request.body && request.body.phone;
    const isPartial = raw === undefined || raw === null || String(raw).trim() === "";
    if (!isPartial || String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on") {
        return next();
    }
    return Promise.resolve()
        .then(() => CaptchaService_leadgate.CaptchaService.validateRequest(request.body, request))
        .then(() => next())
        .catch((error) => response.status(400).send({ success: false, message: (error && error.message) || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } }));
};
''',
r'''/* signup-lead-gate / signup-captcha-shared: the human check on partial bodies.
   It used to be defined here with no memo, so a token this route had just spent
   with Cloudflare was refused a moment later on /send-otp-signup and the pop-up
   could never get past its first box. It is now the shared guard, over the same
   memo authRoute uses. Which bodies are asked has not changed: partial only. */
const SignupCaptchaGuard_1 = require("../middlewares/SignupCaptchaGuard");
const partialBodyCaptchaGuard = SignupCaptchaGuard_1.partialBodyCaptchaGuard;
''',
)])

verify()
if problems:
    print("\nNOT SAFE TO APPLY - " + str(len(problems)) + " problem(s):")
    for x in problems:
        print("  - " + x)
    print("Nothing was written. Re-cut the anchor against the live file; never loosen one.")
    sys.exit(1)
if CHECK:
    print("\nevery anchor present: safe to apply")
    sys.exit(0)
commit()
print("signup captcha shared: done")
