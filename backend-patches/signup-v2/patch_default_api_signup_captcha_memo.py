#!/usr/bin/env python3
"""captcha-memo (F1, 12 Sep 2026 audit): signupCaptchaGuard remembers a token
that Cloudflare has verified once (sha256, Redis when it answers, else the
process) for CAPTCHA_SIGNUP_TTL_MIN minutes (60), because a Turnstile token
verifies exactly once and lives 5 minutes while one sign-up presents it on
/send-otp-signup, the re-send and /signup. Still a no-op until CAPTCHA_SIGNUP=on.
Idempotent, anchored, backs up as .bak-captcha-memo-<stamp>. Usage: <dist dir>"""
import sys, os, shutil, time
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
def patch(rel, edits, marker="captcha-memo"):
    p = os.path.join(d, rel); s = open(p).read()
    if marker in s: print(rel, "already patched"); return
    for old, new, n in edits:
        c = s.count(old); assert c == n, (rel, old[:70], c)
        s = s.replace(old, new)
    shutil.copy2(p, p + ".bak-captcha-memo-" + stamp); open(p, "w").write(s); print(rel, "patched")
OLD = '''const CaptchaService_signup = require("../services/CaptchaService");
const signupCaptchaGuard = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    if (String(process.env.CAPTCHA_SIGNUP || "").toLowerCase() !== "on")
        return next();
    try {
        yield CaptchaService_signup.CaptchaService.validateRequest(request.body, request);
        return next();
    }
    catch (error) {
        return response.status(400).send({ success: false, message: (error === null || error === void 0 ? void 0 : error.message) || "Captcha verification failed", error: { code: "CAPTCHA_FAILED" } });
    }
});
'''
NEW = '''const CaptchaService_signup = require("../services/CaptchaService");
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
'''
patch("routers/authRoute.js", [(OLD, NEW, 1)])
