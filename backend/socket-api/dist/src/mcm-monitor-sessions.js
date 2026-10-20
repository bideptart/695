"use strict";
/*MCM_MONITOR_SESSIONS_V1 (20 Oct 2026) - the monitoring log (CONTRACT-backend-gaps.md, gap 9).
 *
 * socket-api calls record() at the two places a person acts on somebody's call:
 *   "call-monitor"  listen / whisper / barge / intercept (takeover), once the call manager
 *                   (esl-manager, NATS callcenter.monitor) has ACCEPTED it (ok: true);
 *   "call-hangup"   a hang-up asked from a board (Monitoring, Live dashboard, campaign
 *                   summary), once it has been handed to the call manager.
 * One document per action in Mongo <db>.monitor_sessions:
 *   { kind:"session", company_uuid, actor_uuid, actor_name, actor_extension, action,
 *     call_id, target_uuid, via_uuid, target_agent_extension, target_agent_uuid:null,
 *     queue_uuid, domain, started_at, ended_at, rescue, source:"socket-api" }
 * ended_at: the action's own time for a hang-up; null for a monitor session (the call
 * manager does not report when the supervisor's leg ends - the reader closes it at the
 * end of the call it listened to). target_agent_uuid is filled by the reader from the
 * extension (socket-api has no people table).
 *
 * Failure-safe by construction: record() returns at once (the write runs on a later
 * tick), never throws, never awaits anything the action waits for. If Mongo is down the
 * action goes ahead and one warning is logged; nothing is queued or retried.
 *
 * On load it upserts { _id:"__mcm_installed", kind:"meta", at } (first install time kept)
 * - the gateway reads it to say "monitor-sessions" is installed. Rollback removes it.
 * Env: MONITOR_SESSIONS_MONGO_URL (else DB_CONNECTION_STR), MONITOR_SESSIONS_DB (else DB_NAME).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MARK = "MCM_MONITOR_SESSIONS_V1";
const { MongoClient } = require("mongodb"); // loaded with socket-api, so no action ever waits for it
const COLLECTION = "monitor_sessions";
const INSTALLED_ID = "__mcm_installed";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CALL_ID = /^[A-Za-z0-9._@:-]{1,100}$/;
const EXT = /^[0-9A-Za-z*#+_.-]{1,32}$/;
const QUEUE_ID = /^(?:[0-9a-f]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i; // queues are Mongo ids here
const MODES = { "*87": "listen", "*86": "whisper", "*88": "barge", "*89": "intercept",
    listen: "listen", monitor: "listen", spy: "listen", eavesdrop: "listen", whisper: "whisper", coach: "whisper",
    barge: "barge", join: "barge", conference: "barge", takeover: "intercept", intercept: "intercept", steal: "intercept" };

let clientPromise = null;
let warnedAt = 0;
const warn = (msg) => {
    const now = Date.now();
    if (now - warnedAt < 60000) return; // at most one line a minute
    warnedAt = now;
    console.warn("[" + exports.MARK + "] " + msg);
};
const collection = async () => {
    if (!clientPromise) {
        const url = String(process.env.MONITOR_SESSIONS_MONGO_URL || process.env.DB_CONNECTION_STR || "").trim();
        if (!url) throw new Error("no Mongo URL");
        clientPromise = MongoClient.connect(url, { maxPoolSize: 2, serverSelectionTimeoutMS: 3000, connectTimeoutMS: 3000, socketTimeoutMS: 5000 })
            .catch((e) => { clientPromise = null; throw e; });
    }
    const client = await clientPromise;
    const name = String(process.env.MONITOR_SESSIONS_DB || process.env.DB_NAME || "").trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) throw new Error("no Mongo database name");
    return client.db(name).collection(COLLECTION);
};

const str = (v, re, max = 100) => { const s = String(v == null ? "" : v).trim().slice(0, max); return re ? (re.test(s) ? s : null) : (s || null); };
const actorOf = (user) => {
    const u = user || {};
    const uuid = str(u.uuid || u.user_uuid || u.userUuid, UUID);
    const name = [u.first_name, u.last_name].map((x) => String(x || "").trim()).filter(Boolean).join(" ") || str(u.name, null, 160);
    return { company_uuid: str(u.company_uuid, UUID), actor_uuid: uuid, actor_name: name || null, actor_extension: str(u.extension, EXT), domain: str(u.domain, null, 253) };
};

/** Build the document (pure; exported for the tests). kind: "monitor" | "hangup". */
const buildDoc = (kind, user, data, result, now = new Date()) => {
    const a = actorOf(user);
    if (!a.company_uuid || !a.actor_uuid) return null; // a service socket (transcriber) or no identity: nothing to say
    const d = data || {};
    const r = result || {};
    if (kind === "monitor") {
        const action = MODES[String(r.mode || d.code || d.mode || d.action || "").trim().toLowerCase()] || MODES[String(d.code || "").trim().slice(0, 3)] || null;
        return Object.assign({ kind: "session" }, a, {
            action: action || "listen",
            call_id: str(d.call_uuid || d.target_uuid || d.uuid, CALL_ID),
            target_uuid: str(r.target_uuid, CALL_ID),
            via_uuid: str(r.via_uuid, CALL_ID),
            target_agent_extension: str(r.agent_extension || d.agent_extension || d.target_extension, EXT),
            target_agent_uuid: null,
            queue_uuid: str(d.queue_uuid, QUEUE_ID),
            started_at: now,
            ended_at: null,
            rescue: false,
            source: "socket-api",
        });
    }
    const call = str(d.call_uuid || d.uuid || d.sipCallId, CALL_ID);
    if (!call) return null;
    return Object.assign({ kind: "session" }, a, {
        action: "hangup",
        call_id: call,
        target_uuid: call,
        via_uuid: null,
        target_agent_extension: str(d.agent_extension || d.extension, EXT),
        target_agent_uuid: null,
        queue_uuid: str(d.queue_uuid, QUEUE_ID),
        started_at: now,
        ended_at: now,
        rescue: !!d.rescue,
        source: "socket-api",
    });
};
exports.buildDoc = buildDoc;

/** Fire and forget. Never throws, never delays the caller. */
const record = (kind, user, data, result) => {
    let doc;
    try {
        if (kind === "monitor" && !(result && result.ok === true)) return; // refused: nothing happened
        doc = buildDoc(kind, user, data, result);
    }
    catch (e) { return; }
    if (!doc) return;
    setImmediate(() => {
        collection()
            .then((c) => c.insertOne(doc))
            .catch((e) => warn("log write skipped: " + ((e && e.message) || e)));
    });
};
exports.record = record;

/* Announce the install (and the index the reader uses), once, a moment after start. */
const announce = () => collection()
    .then(async (c) => {
        await c.updateOne({ _id: INSTALLED_ID }, { $setOnInsert: { kind: "meta", at: new Date(), mark: exports.MARK } }, { upsert: true });
        await c.createIndex({ company_uuid: 1, started_at: -1 }, { name: "company_started" });
    })
    .catch((e) => warn("install note not written (will try again on the next restart): " + ((e && e.message) || e)));
exports.announce = announce;
if (!process.env.MCM_MONITOR_SESSIONS_NO_ANNOUNCE) setImmediate(() => { announce(); }); // also opens the connection before the first action
