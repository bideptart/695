"use strict";
/* MCM_MEDIA_SIGNED_LINKS_V1 - default-api side of the round (docs/MEDIA-SIGNED-LINKS.md).
 *
 * Installed as dist/helpers/mcmSecurityRound.js. Holds the small decisions the
 * patched routes call, so the dist edits stay one line each and the decisions
 * can be tested on their own:
 *
 *   directGate      Part 1 - the signed-link check on the public direct route
 *   greetPermOpts   Part 2 D/E - options for RequirePermission (report mode on request)
 *   phoneSystemKey  Part 2 D - add vs edit key for IVR / queue upserts
 *   storageGate     Part 2 F - the plan storage quota, the same rule as MediaController
 *   aiBotGate       Part 2 G - ai-bot-login needs the internal secret, from loopback, not via nginx
 */
Object.defineProperty(exports, "__esModule", { value: true });
const crypto = require("crypto");
const mediaLinkToken = require("./mediaLinkToken");

exports.MARKER = "MCM_MEDIA_SIGNED_LINKS_V1";

/* ------------------------------------------------------------ helpers */
const safeEqual = (a, b) => {
    const x = Buffer.from(String(a == null ? "" : a), "utf8");
    const y = Buffer.from(String(b == null ? "" : b), "utf8");
    /* hash both first: equal length for timingSafeEqual, and the length of the
       secret is not leaked by an early return */
    const hx = crypto.createHash("sha256").update(x).digest();
    const hy = crypto.createHash("sha256").update(y).digest();
    return crypto.timingSafeEqual(hx, hy) && x.length === y.length && x.length > 0;
};
exports.safeEqual = safeEqual;

const internalSecret = (env) => String((env || process.env).PRIVATE_CALL_SECRET || "").trim();

/* The internal callers' bearer, exactly as directTypeGuard already accepts it
   for the non-public types. */
const hasInternalBearer = (request, env) => {
    const expected = internalSecret(env);
    const parts = String((request && request.headers && request.headers.authorization) || "").trim().split(/\s+/);
    return Boolean(expected) && parts.length === 2 && parts[0].toLowerCase() === "bearer" && safeEqual(parts[1], expected);
};
exports.hasInternalBearer = hasInternalBearer;

const uaClass = (request) => {
    const ua = String((request && request.headers && request.headers["user-agent"]) || "none");
    return ua.split(/[\s;(]/)[0].slice(0, 24).replace(/[^A-Za-z0-9._/-]/g, "") || "none";
};

/* ------------------------------------------------------------ Part 1 */
/**
 * For a public type (fax, video_recording) on /api/media/direct: refuse a link
 * whose exp/sig are present but wrong, expired or stretched; in "enforce" mode
 * also refuse a link with neither; in "log" mode (the grace release) let an
 * unsigned link through and write one line saying so - no object name, no
 * company, nothing but the type, the client family and whether nginx carried it.
 */
function directGate(request, type, env) {
    env = env || process.env;
    if (hasInternalBearer(request, env)) return { ok: true };
    const q = (request && request.query) || {};
    const p = (request && request.params) || {};
    const one = (v) => (Array.isArray(v) ? "__many__" : v);
    const verdict = mediaLinkToken.verifyDirect({
        uuid: p.uuid, type, file_name: p.file_name, exp: one(q.exp), sig: one(q.sig), env,
    });
    if (!verdict.ok) {
        console.warn(`[MEDIA_LINK_REFUSED] type=${type} reason=${verdict.reason} ua=${uaClass(request)}`);
        return { ok: false, status: verdict.status, body: { success: false, error: { message: verdict.message, service: "MEDIA" } } };
    }
    if (verdict.signed) return { ok: true };
    if (mediaLinkToken.linkMode(env) === "enforce") {
        return { ok: false, status: 401, body: { success: false, error: { message: "This link needs a signature. Open the file again from the app.", service: "MEDIA" } } };
    }
    const via = request && request.headers && (request.headers["x-forwarded-for"] || request.headers["x-real-ip"]) ? "nginx" : "direct";
    console.warn(`[MEDIA_LINK_UNSIGNED] type=${type} ua=${uaClass(request)} via=${via} mode=log`);
    return { ok: true };
}
exports.directGate = directGate;

/* ------------------------------------------------------------ Part 2 D/E */
/* GREET_PERMISSION_MODE=report runs the new D/E guards in report mode (log
   "would have refused", let through) for a release; unset follows
   PERMISSION_ENFORCE like every other guard. */
exports.greetPermOpts = (env) => (String((env || process.env).GREET_PERMISSION_MODE || "").trim().toLowerCase() === "report" ? { mode: "report" } : {});

/* phone_system_action.action.* is the shape every live tree carries (see
   constants/c12Permissions: access.QUEUE.action.* resolves in 0 of 24). An
   upsert carrying an existing uuid edits; one without adds. */
exports.phoneSystemKey = (request) => {
    const uuid = request && request.body && request.body.uuid;
    return typeof uuid === "string" && uuid.trim() ? "phone_system_action.action.edit" : "phone_system_action.action.add";
};

/* ------------------------------------------------------------ Part 2 F */
/**
 * The plan storage quota, the same rule MediaController.getUploadSignedUrl
 * applies (plans.free_storage + companies.extra_storage_space against the
 * bucket figure media-api returned with the upload URL; "profile" exempt).
 * Returns { ok:true } or { ok:false, status, body }.
 */
function storageGate(opts, models) {
    return (async () => {
        const def = (m) => (m && m.__esModule ? m.default : m);
        models = models || {
            Company: def(require("../models/Company")),
            Plan: def(require("../models/Plan")),
        };
        const uploadType = String(opts.uploadType || "").trim().toLowerCase();
        const company = await models.Company.findOne({ where: { uuid: opts.companyUuid }, attributes: ["uuid", "plan_uuid", "extra_storage_space"] });
        if (!company) return { ok: false, status: 404, body: { success: false, message: "Invalid UUID", error: { message: "Invalid UUID" } } };
        const plan = await models.Plan.findOne({ where: { uuid: company.plan_uuid }, attributes: ["uuid", "free_storage"] });
        if (!plan) return { ok: false, status: 404, body: { success: false, message: "Plan not found", error: { message: "Plan not found" } } };
        const allowed = Number(plan.free_storage == null ? 0 : plan.free_storage) + Number(company.extra_storage_space == null ? 0 : company.extra_storage_space);
        const r = opts.mediaResult || {};
        const used = Number(r.get_bucket_size && r.get_bucket_size.total_size_gb);
        const usedGb = Number.isFinite(used) ? used : 0;
        if (uploadType !== "profile" && usedGb > allowed) {
            return {
                ok: false, status: 422,
                body: { success: false, message: "Storage limit exceeded", error: { message: "Storage limit exceeded", details: { total_allowed_gb: allowed, total_used_gb: usedGb } } },
            };
        }
        return { ok: true };
    })();
}
exports.storageGate = storageGate;

/* ------------------------------------------------------------ Part 2 G */
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/**
 * ai-bot-login mints a JWT for a body-supplied sessionId. Only an internal
 * caller on this host may ask: the body `token` (what chat-agent already sends)
 * or an `Authorization: Bearer` must equal PRIVATE_CALL_SECRET, the TCP peer
 * must be loopback, and the request must not have come through nginx (nginx
 * always adds X-Forwarded-For / X-Real-IP here, and its own peer is loopback).
 */
function aiBotGate(request, env) {
    env = env || process.env;
    const expected = internalSecret(env);
    const refuse = { ok: false, status: 403, body: { success: false, message: "Not allowed." } };
    if (!expected) return refuse;
    const peer = String((request && (request.socket && request.socket.remoteAddress)) || (request && request.connection && request.connection.remoteAddress) || "");
    const h = (request && request.headers) || {};
    if (!LOOPBACK.has(peer) || h["x-forwarded-for"] || h["x-real-ip"]) return refuse;
    const bodyToken = request && request.body && request.body.token;
    if (safeEqual(bodyToken, expected) || hasInternalBearer(request, env)) return { ok: true };
    return refuse;
}
exports.aiBotGate = aiBotGate;
