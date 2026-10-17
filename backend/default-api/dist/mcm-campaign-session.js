"use strict";
/* MCM_CAMPAIGN_SESSION_MODE_V1 (17 Oct 2026) - POST /api/user/campaign-session
 *
 * An agent who joins a campaign picks "Blended" or "Protected". Protected means
 * outside callers to the agent's OWN number go to the agent's own voicemail
 * while the session lasts (the switch side is fs-xml-api's person_call_plan,
 * campaign_session.py). The portal calls this route:
 *
 *   {mode: "protected", campaign_id}  when the session starts, and every 5 min
 *   {mode: "off",       campaign_id}  when it ends or changes to Blended
 *
 * protected: call_forwarding.campaign_session =
 *              {mode: "protected", campaign_id, until: now + 900, set_at: now}
 *            -> {success: true, data: {until}}
 * off:       the key is removed only when its campaign_id is this one, so one
 *            window cannot lift another campaign's session
 *            -> {success: true, data: {cleared: true|false}}
 *
 * Writes ONLY the signed-in person's own row (req.auth.uuid; nothing in the
 * body names a person) and ONLY users.call_forwarding (not even updated_at).
 * Race-safe: one transaction, the row locked with SELECT ... FOR UPDATE, the
 * stored text read as text and written back in the same storage format it had
 * (a JSON object stays an object; a JSON *string* holding the object - rows
 * some older screens wrote - stays a string), every other key kept as it was.
 * A stored value that cannot be read as an object is never overwritten (409).
 *
 * Installed by server/services-104/apply-campaign-session-mode.sh into
 * default-api/dist, required from routers/userRoute.js behind AuthMiddleware.
 */
Object.defineProperty(exports, "__esModule", { value: true });

const MARK = "MCM_CAMPAIGN_SESSION_MODE_V1";
const WINDOW_SECONDS = 900;
const MODES = new Set(["protected", "off"]);
const CAMPAIGN_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/* Tokens that pass AuthMiddleware without being a signed-in person. */
const REFUSED_TOKEN_TYPES = new Set(["guest", "aiBot"]);

const SELECT_SQL =
    "SELECT CAST(call_forwarding AS CHAR) AS cf FROM users " +
    "WHERE uuid = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE";
const UPDATE_SQL = "UPDATE users SET call_forwarding = ? WHERE uuid = ? AND deleted_at IS NULL";

class Unreadable extends Error {
}

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/* The stored column -> {format: "object"|"string", value: {...}}. Mirrors the
   User model's getter (a string is JSON.parse'd once more), but keeps note of
   which form the row was in. */
function decode(stored) {
    if (stored === null || stored === undefined)
        return { format: "object", value: {} };
    if (Buffer.isBuffer(stored))
        stored = stored.toString("utf8");
    if (typeof stored !== "string") {
        // A driver that parsed the column itself (not the CAST used here).
        if (isPlainObject(stored))
            return { format: "object", value: stored };
        throw new Unreadable("call_forwarding is not an object");
    }
    if (stored.trim() === "")
        return { format: "object", value: {} };
    let outer;
    try {
        outer = JSON.parse(stored);
    }
    catch (e) {
        throw new Unreadable("call_forwarding is not JSON");
    }
    if (outer === null)
        return { format: "object", value: {} };
    if (typeof outer === "string") {
        if (outer.trim() === "")
            return { format: "string", value: {} };
        let inner;
        try {
            inner = JSON.parse(outer);
        }
        catch (e) {
            throw new Unreadable("call_forwarding holds a string that is not JSON");
        }
        if (inner === null)
            return { format: "string", value: {} };
        if (!isPlainObject(inner))
            throw new Unreadable("call_forwarding holds a string that is not an object");
        return { format: "string", value: inner };
    }
    if (!isPlainObject(outer))
        throw new Unreadable("call_forwarding is not an object");
    return { format: "object", value: outer };
}

/* {format, value} -> the text to store. MySQL parses it into the JSON column
   (or keeps it verbatim in a text column): an object for "object", a JSON
   string holding the object for "string". */
function encode(format, value) {
    const json = JSON.stringify(value);
    return format === "string" ? JSON.stringify(json) : json;
}

function validate(body) {
    const b = isPlainObject(body) ? body : {};
    const mode = b.mode;
    const campaignId = b.campaign_id;
    if (typeof mode !== "string" || !MODES.has(mode))
        return { error: "mode must be 'protected' or 'off'" };
    if (typeof campaignId !== "string" || !CAMPAIGN_ID_RE.test(campaignId))
        return { error: "campaign_id must be 1-64 characters of A-Z, a-z, 0-9, _ or -" };
    return { mode, campaignId };
}

function makeHandler(opts = {}) {
    const getSequelize = opts.sequelize
        ? () => opts.sequelize
        : () => require("./config/database").sequelize;
    const nowSeconds = opts.now || (() => Math.floor(Date.now() / 1000));
    const logger = opts.logger || console;

    return async function campaignSession(req, res) {
        const auth = (req && req.auth) || {};
        const userUuid = String(auth.uuid || "").trim();
        if (!userUuid || REFUSED_TOKEN_TYPES.has(String(auth.type || "")) || !auth.current_device_uuid) {
            return res.status(403).json({ success: false, message: "Only a signed-in person can set a campaign session." });
        }
        const input = validate(req.body);
        if (input.error) {
            return res.status(422).json({ success: false, message: input.error });
        }
        const { mode, campaignId } = input;
        const sequelize = getSequelize();
        const now = nowSeconds();
        let previous = null;
        try {
            const data = await sequelize.transaction(async (transaction) => {
                const rows = await sequelize.query(SELECT_SQL, {
                    replacements: [userUuid], type: "SELECT", transaction,
                });
                if (!Array.isArray(rows) || rows.length === 0) {
                    throw new Unreadable("no such person");
                }
                const { format, value } = decode(rows[0].cf);
                previous = isPlainObject(value.campaign_session) ? value.campaign_session : null;
                if (mode === "protected") {
                    const until = now + WINDOW_SECONDS;
                    value.campaign_session = { mode: "protected", campaign_id: campaignId, until, set_at: now };
                    await sequelize.query(UPDATE_SQL, {
                        replacements: [encode(format, value), userUuid], type: "UPDATE", transaction,
                    });
                    return { until };
                }
                if (previous && previous.campaign_id === campaignId) {
                    delete value.campaign_session;
                    await sequelize.query(UPDATE_SQL, {
                        replacements: [encode(format, value), userUuid], type: "UPDATE", transaction,
                    });
                    return { cleared: true };
                }
                return { cleared: false };
            });
            // One line when the state changes; the 5-minute heartbeat stays quiet.
            const changed = mode === "off"
                ? data.cleared
                : !(previous && previous.mode === "protected" && previous.campaign_id === campaignId
                    && Number(previous.until) > now);
            if (changed) {
                logger.log(`${MARK} campaign session ${mode === "off" ? "ended" : "protected"} user=${userUuid} campaign=${campaignId}`
                    + (mode === "protected" ? ` until=${data.until}` : ""));
            }
            return res.status(200).json({ success: true, data });
        }
        catch (err) {
            if (err instanceof Unreadable) {
                logger.warn(`${MARK} campaign session not written user=${userUuid}: ${err.message}`);
                return res.status(409).json({ success: false, message: "Your call settings could not be read, so the campaign session was not saved." });
            }
            logger.error(`${MARK} campaign session failed user=${userUuid}: ${err && err.message}`);
            return res.status(500).json({ success: false, message: "The campaign session could not be saved." });
        }
    };
}

exports.MARK = MARK;
exports.WINDOW_SECONDS = WINDOW_SECONDS;
exports.decode = decode;
exports.encode = encode;
exports.validate = validate;
exports.makeHandler = makeHandler;
exports.campaignSession = makeHandler();
