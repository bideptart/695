{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.buildLiveCallWrite = exports.eventTypeOf = exports.LIVE_CALL_TTL_SECONDS = void 0;
/**
 * Pure half of the live_calls writer: what one switch event does to the row.
 * No imports, so the suite runs it without the database or the path alias.
 * The status words are the ones the monitoring screens already accept
 * (answered, connecting, ringing, bridged, on_hold, waiting).
 */
exports.LIVE_CALL_TTL_SECONDS = 2 * 60 * 60;
const STATUS_FOR_EVENT = {
    "call-start": "ringing",
    "call-ringing": "ringing",
    "call-answered": "answered",
    "call-bridge": "bridged",
    "queue-call-bridge": "bridged",
    "call-hold": "on_hold",
    "call-waiting": "waiting",
};
const clean = (value) => String(value ?? "").trim();
const asDate = (value, fallback) => {
    if (value instanceof Date && !Number.isNaN(value.getTime()))
        return value;
    const text = clean(value);
    if (!text)
        return fallback;
    const numeric = Number(text);
    // esl-manager sends epoch seconds or microseconds for FreeSWITCH times
    if (Number.isFinite(numeric) && numeric > 0) {
        const ms = numeric > 1e14 ? numeric / 1000 : numeric > 1e11 ? numeric : numeric * 1000;
        const parsed = new Date(ms);
        return Number.isNaN(parsed.getTime()) ? fallback : parsed;
    }
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? fallback : parsed;
};
/** The event type: the payload's own word first, then the subject's last part. */
function eventTypeOf(subject, payload) {
    return clean(payload?.type) || clean(subject).split(".").pop() || "";
}
exports.eventTypeOf = eventTypeOf;
/** Pure: what one switch event does to the live_calls row. */
function buildLiveCallWrite(subject, payload, now = new Date()) {
    const callUuid = clean(payload?.call_uuid);
    if (!callUuid)
        return { op: "ignore", callUuid: "", reason: "no call_uuid" };
    const type = eventTypeOf(subject, payload);
    if (type === "call-end")
        return { op: "remove", callUuid };
    const status = STATUS_FOR_EVENT[type];
    if (!status)
        return { op: "ignore", callUuid, reason: `no live status for ${type || "an unnamed event"}` };
    const direction = clean(payload?.direction).toLowerCase();
    const set = {
        status,
        updated_at: now,
    };
    const copy = [
        ["domain", "domain"],
        ["company_uuid", "company_uuid"],
        ["caller_number", "caller_number"],
        ["called_number", "called_number"],
        ["direction", "direction"],
        ["call_type", "call_type"],
        ["agent_extension", "agent_extension"],
        ["sip_call_id", "sip_call_id"],
        ["b_leg_uuid", "b_leg_uuid"],
        ["contact_name", "contact_name"],
        ["contact_uuid", "contact_uuid"],
        ["did_number", "did_number"],
        ["current_context", "current_context"],
        ["forward_type", "forward_type"],
        ["forward_value", "forward_value"],
        ["forward_name", "forward_name"],
        ["ai_agent_status", "ai_agent_status"],
    ];
    for (const [field, key] of copy) {
        const value = clean(payload?.[key]);
        if (value)
            set[field] = value;
    }
    if (!set.company_uuid) {
        const accountcode = clean(payload?.accountcode);
        if (accountcode)
            set.company_uuid = accountcode;
    }
    const agent = clean(payload?.answered_by) || clean(payload?.agent_extension);
    if (agent && (status === "bridged" || status === "answered"))
        set.agent_extension = agent;
    if (status === "answered" || status === "bridged")
        set.answered_at = asDate(payload?.answered_time, now);
    if (status === "bridged")
        set.bridged_at = now;
    if (status === "ringing")
        set.ringing_at = now;
    // campaign calls carry their campaign; kept so the board can group them
    const campaignUuid = clean(payload?.campaign_uuid);
    if (campaignUuid)
        set.campaign_uuid = campaignUuid;
    const campaignNumberUuid = clean(payload?.campaign_number_uuid);
    if (campaignNumberUuid)
        set.campaign_number_uuid = campaignNumberUuid;
    const setOnInsert = {
        call_uuid: callUuid,
        started_at: asDate(payload?.start_time, now),
        at_risk: false,
        ai_monitoring: false,
        lead_captured: false,
        call_dialed: direction === "outbound",
        created_at: now,
    };
    // the schema requires these; the payload may not name them on every event
    if (!set.call_type)
        setOnInsert.call_type = direction === "outbound" ? "outbound" : "inbound";
    if (!set.caller_number)
        setOnInsert.caller_number = "unknown";
    if (!set.company_uuid)
        setOnInsert.company_uuid = "";
    return { op: "upsert", callUuid, set, setOnInsert };
}
exports.buildLiveCallWrite = buildLiveCallWrite;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dialer/liveCallWrite.ts?
}