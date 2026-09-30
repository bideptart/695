"use strict";
/* The pure part of "trusted devices": no database, no Express, no imports.
 *
 * What a trusted device IS on this platform
 * -----------------------------------------
 * `/send-otp` (AuthController.sendOtp) skips the emailed code when the `otp`
 * table holds a row for this email + this device_id with verified = 1 and a
 * created_at inside the last TRUSTED_DEVICE_DAYS (default 30) - and the
 * person ticked "remember this device". `/login` reads the same kind of row to
 * decide whether it may hand out a token straight away. So trust lives in
 * `otp`, keyed by device_id, and it is per email address.
 *
 * Sessions live somewhere else: `devices_securities` holds one row per signed-in
 * device (also keyed by device_id, plus the session's own uuid). A device can
 * be signed in without being trusted (it passed a code more than 30 days ago,
 * or never ticked the box) and can be trusted without being signed in (the
 * person signed out, but the verified row is still inside the window).
 *
 * The screen wants one list. `mergeDevices` folds both sources by device_id,
 * and everything here is testable without a server (see
 * backend-patches/trusted-devices-profile/tests).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.emailVariants = exports.readTrustDays = exports.describeTwoStep = exports.parseRevokeId = exports.mergeDevices = exports.describeUserAgent = exports.addDays = exports.SESSION_ID_PREFIX = void 0;
exports.SESSION_ID_PREFIX = "session:";
const toIso = (value) => {
    if (value === null || value === undefined || value === "")
        return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const earliest = (a, b) => {
    if (!a)
        return b;
    if (!b)
        return a;
    return a < b ? a : b;
};
const latest = (a, b) => {
    if (!a)
        return b;
    if (!b)
        return a;
    return a > b ? a : b;
};
const addDays = (iso, days) => new Date(new Date(iso).getTime() + days * 86400000).toISOString();
exports.addDays = addDays;
/* A short human label from a browser user-agent string. Deliberately small:
   the five browsers and five platforms people actually sign in from. Anything
   else falls back to the device type, never to an empty string, so the row
   always has a name. */
const describeUserAgent = (ua, deviceType) => {
    const s = String(ua || "");
    let browser = "";
    if (/Edg\//.test(s))
        browser = "Edge";
    else if (/OPR\/|Opera/.test(s))
        browser = "Opera";
    else if (/Firefox\//.test(s))
        browser = "Firefox";
    else if (/Chrome\//.test(s) && !/Chromium/.test(s))
        browser = "Chrome";
    else if (/Safari\//.test(s) && /Version\//.test(s))
        browser = "Safari";
    let platform = "";
    if (/Windows/.test(s))
        platform = "Windows";
    else if (/iPhone|iPad|iPod/.test(s))
        platform = "iPhone or iPad";
    else if (/Mac OS X|Macintosh/.test(s))
        platform = "Mac";
    else if (/Android/.test(s))
        platform = "Android";
    else if (/Linux/.test(s))
        platform = "Linux";
    if (browser && platform)
        return `${browser} on ${platform}`;
    if (browser)
        return browser;
    if (platform)
        return platform;
    switch (String(deviceType || "").toUpperCase()) {
        case "A":
            return "Android app";
        case "I":
            return "iPhone app";
        case "D":
            return "Desktop app";
        case "W":
            return "Web browser";
        default:
            return s.trim() ? s.trim().slice(0, 40) : "Unknown device";
    }
};
exports.describeUserAgent = describeUserAgent;
/* One entry per device_id (plus one per id-less session), newest activity
   first, the current device always at the top. */
const mergeDevices = (sessions, trust, { trustDays, currentSessionUuid, now = new Date() }) => {
    var _a, _b, _c, _d, _e, _f, _g;
    const byId = new Map();
    const nowIso = now.toISOString();
    for (const s of sessions) {
        const deviceId = s.device_id ? String(s.device_id).trim() : "";
        const key = deviceId || `${exports.SESSION_ID_PREFIX}${s.uuid}`;
        const created = toIso(s.created_at);
        const updated = toIso(s.updated_at);
        const isCurrent = !!currentSessionUuid && s.uuid === currentSessionUuid;
        const existing = byId.get(key);
        if (existing) {
            /* Two sessions for one device id (saveDeviceSession keeps just one,
               but old rows exist). Keep the newer session as the face of the
               row and widen the seen window. */
            existing.first_seen = earliest(existing.first_seen, created);
            existing.last_seen = latest(existing.last_seen, updated || created);
            existing.is_current = existing.is_current || isCurrent;
            if (isCurrent || (updated || created || "") > (existing.last_seen || "")) {
                existing.session_uuid = s.uuid;
                existing.ip_address = (_a = s.ip_address) !== null && _a !== void 0 ? _a : existing.ip_address;
                existing.user_agent = (_b = s.user_agent) !== null && _b !== void 0 ? _b : existing.user_agent;
                existing.app_version = (_c = s.version) !== null && _c !== void 0 ? _c : existing.app_version;
            }
            continue;
        }
        byId.set(key, {
            id: key,
            device_id: deviceId || null,
            session_uuid: s.uuid,
            label: (0, exports.describeUserAgent)(s.user_agent, s.device_type),
            device_type: (_d = s.device_type) !== null && _d !== void 0 ? _d : null,
            ip_address: (_e = s.ip_address) !== null && _e !== void 0 ? _e : null,
            user_agent: (_f = s.user_agent) !== null && _f !== void 0 ? _f : null,
            app_version: (_g = s.version) !== null && _g !== void 0 ? _g : null,
            first_seen: created,
            last_seen: updated || created,
            signed_in: true,
            trusted: false,
            trusted_since: null,
            trusted_until: null,
            is_current: isCurrent,
        });
    }
    for (const t of trust) {
        const deviceId = String(t.device_id || "").trim();
        if (!deviceId)
            continue;
        const since = toIso(t.verified_at);
        if (!since)
            continue;
        const until = (0, exports.addDays)(since, trustDays);
        /* The SQL already limits to the window, but the boundary is re-checked
           here so a row that slipped through (clock skew, a wider query) is
           never shown as trusted when the login path would not honour it. */
        if (until <= nowIso)
            continue;
        const existing = byId.get(deviceId);
        if (existing) {
            existing.trusted = true;
            existing.trusted_since = since;
            existing.trusted_until = until;
            existing.first_seen = earliest(existing.first_seen, since);
            continue;
        }
        byId.set(deviceId, {
            id: deviceId,
            device_id: deviceId,
            session_uuid: null,
            label: "Device that passed a code",
            device_type: null,
            ip_address: null,
            user_agent: null,
            app_version: null,
            first_seen: since,
            last_seen: since,
            signed_in: false,
            trusted: true,
            trusted_since: since,
            trusted_until: until,
            is_current: false,
        });
    }
    return Array.from(byId.values()).sort((a, b) => {
        if (a.is_current !== b.is_current)
            return a.is_current ? -1 : 1;
        return (b.last_seen || "").localeCompare(a.last_seen || "");
    });
};
exports.mergeDevices = mergeDevices;
const parseRevokeId = (raw) => {
    const id = String(raw !== null && raw !== void 0 ? raw : "").trim();
    if (!id)
        return { kind: "invalid", reason: "Say which device to revoke." };
    if (id.length > 200)
        return { kind: "invalid", reason: "That device id is too long." };
    if (id.startsWith(exports.SESSION_ID_PREFIX)) {
        const uuid = id.slice(exports.SESSION_ID_PREFIX.length).trim();
        if (!/^[0-9a-f-]{36}$/i.test(uuid))
            return { kind: "invalid", reason: "That session id is not valid." };
        return { kind: "session", sessionUuid: uuid };
    }
    return { kind: "device", deviceId: id };
};
exports.parseRevokeId = parseRevokeId;
/* The card's one-line reason. `status` is what the sign-in helpers decided;
   none given = enforced, the direction sign-in fails in. Since 13 Sep 2026
   the emailed code is opt-in per company, and while a company requires it the
   30-day device trust is refused (AuthController.sendOtp), so no sentence
   here says a trusted device skips the code - none does today. */
const describeTwoStep = (trustDays, email, status) => {
    const where = email ? ` to ${email}` : "";
    const enforced = !status || status.enforced !== false;
    const exempt = !enforced && !!(status && status.exempt);
    const unreadable = enforced && !!(status && status.unreadable);
    const reason = enforced
        ? unreadable
            ? `Every sign-in needs your password and a code emailed${where}. Your company's rule could not be read just now, so the code is asked for.`
            : `Every sign-in needs your password and a code emailed${where}. Your company requires the code at every sign-in, so a trusted device does not skip it.`
        : exempt
            ? "Your company requires a code at sign-in, but you are on its exception list, so you sign in with your password only."
            : "Sign-in needs only your password. An administrator can turn on Require MFA under Company > Security.";
    return {
        enforced,
        exempt,
        method: "email_code",
        trust_days: trustDays,
        reason,
    };
};
exports.describeTwoStep = describeTwoStep;
const readTrustDays = (raw, fallback = 30) => {
    const n = parseInt(String(raw !== null && raw !== void 0 ? raw : "").trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
};
exports.readTrustDays = readTrustDays;
/* The address forms the otp rows may have been written under. sendOtp lower-
   cases and trims; the older login path used the address as typed. Both are
   deleted so a row written either way cannot survive a revoke. */
const emailVariants = (email) => {
    const raw = String(email !== null && email !== void 0 ? email : "").trim();
    if (!raw)
        return [];
    const lower = raw.toLowerCase();
    return lower === raw ? [raw] : [raw, lower];
};
exports.emailVariants = emailVariants;
