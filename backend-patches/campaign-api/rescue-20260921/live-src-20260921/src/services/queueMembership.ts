{
/* A person's seat in a queue when they are suspended, restored, or gone.
 *
 * Pure functions over the records campaign-api owns. A queue record carries
 * `members` (the roster the website edits); each save also rebuilds one
 * `agents` row per member (what the switch's agent service rings) and one
 * `tiers` row (their ring round). Suspending a person must stop the agent
 * service offering them without losing their seat, so:
 *
 *   suspend  the member entry stays and gains `suspended_member`
 *            { at, reason }; the agent row is set "Logged Out" (which the
 *            agent service never rings) and carries the same marker; the
 *            tier row carries the marker.
 *   restore  the marker comes off all three. The agent row stays "Logged
 *            Out": they are not signed in yet, and signing in sets it the
 *            way it always has.
 *   remove   the member entry, the agent row and the tier row are deleted.
 *            Used by the 72-hour purge, when a restore is no longer possible.
 *
 * A marker already present is left as it is (the first reason and time are
 * the true ones), so calling suspend twice, or suspend then remove-and-mark,
 * changes nothing the second time.
 */
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.agentName = exports.agentStatusForMember = exports.carryMarkers = exports.tierUpdateFor = exports.agentUpdateFor = exports.applyToMembers = exports.marker = exports.memberMatches = exports.MARKER_FIELD = exports.MEMBERSHIP_ACTIONS = void 0;
exports.MEMBERSHIP_ACTIONS = ["suspend", "restore", "remove"];
exports.MARKER_FIELD = "suspended_member";
/** The member entry that is this person. Entries are objects with `user_uuid` (older saves used `value`). */
function memberMatches(member, user_uuid) {
    if (!member || typeof member !== "object")
        return false;
    const target = String(user_uuid ?? "").trim();
    if (!target)
        return false;
    return String(member.user_uuid ?? "").trim() === target || String(member.value ?? "").trim() === target;
}
exports.memberMatches = memberMatches;
function marker(now, reason) {
    return { at: now.toISOString(), reason: String(reason || "suspended") };
}
exports.marker = marker;
/** The roster after the action. Never mutates the input. */
function applyToMembers(members, user_uuid, action, now, reason = "") {
    const list = Array.isArray(members) ? members : [];
    const out = [];
    const matched = [];
    let changed = 0;
    for (const entry of list) {
        if (!memberMatches(entry, user_uuid)) {
            out.push(entry);
            continue;
        }
        matched.push(entry);
        if (action === "remove") {
            changed++;
            continue;
        }
        if (action === "suspend") {
            if (entry[exports.MARKER_FIELD]) {
                out.push(entry);
            }
            else {
                out.push({ ...entry, [exports.MARKER_FIELD]: marker(now, reason) });
                changed++;
            }
            continue;
        }
        /* restore */
        if (entry[exports.MARKER_FIELD]) {
            const { [exports.MARKER_FIELD]: _gone, ...rest } = entry;
            out.push(rest);
            changed++;
        }
        else {
            out.push(entry);
        }
    }
    return { members: out, matched, changed };
}
exports.applyToMembers = applyToMembers;
/** The Mongo update for this person's `agents` row(s) in one queue; null means delete them. */
function agentUpdateFor(action, now, reason = "") {
    if (action === "remove")
        return null;
    if (action === "suspend") {
        return {
            $set: {
                status: "Logged Out",
                state: "Logged Out",
                last_status_change: Math.floor(now.getTime() / 1000),
                [exports.MARKER_FIELD]: marker(now, reason),
            },
        };
    }
    return { $unset: { [exports.MARKER_FIELD]: "" } };
}
exports.agentUpdateFor = agentUpdateFor;
/** The Mongo update for this person's `tiers` row(s) in one queue; null means delete them. */
function tierUpdateFor(action, now, reason = "") {
    if (action === "remove")
        return null;
    if (action === "suspend")
        return { $set: { [exports.MARKER_FIELD]: marker(now, reason) } };
    return { $unset: { [exports.MARKER_FIELD]: "" } };
}
exports.tierUpdateFor = tierUpdateFor;
/**
 * On a queue save the website sends the roster back without knowing about
 * markers. Carry each existing marker onto the incoming entry for the same
 * person, so re-saving a queue never quietly un-suspends somebody.
 */
function carryMarkers(existing, incoming) {
    const list = Array.isArray(incoming) ? incoming : [];
    const had = Array.isArray(existing) ? existing : [];
    const markers = new Map();
    for (const entry of had) {
        if (entry && typeof entry === "object" && entry[exports.MARKER_FIELD]) {
            const key = String(entry.user_uuid ?? entry.value ?? "").trim();
            if (key)
                markers.set(key, entry[exports.MARKER_FIELD]);
        }
    }
    if (!markers.size)
        return list;
    return list.map((entry) => {
        if (!entry || typeof entry !== "object" || entry[exports.MARKER_FIELD])
            return entry;
        const key = String(entry.user_uuid ?? entry.value ?? "").trim();
        const found = key ? markers.get(key) : undefined;
        return found ? { ...entry, [exports.MARKER_FIELD]: found } : entry;
    });
}
exports.carryMarkers = carryMarkers;
/** The status a rebuilt agent row starts in: a suspended member is never offered. */
function agentStatusForMember(member) {
    if (member && typeof member === "object" && member[exports.MARKER_FIELD])
        return { status: "Logged Out", state: "Logged Out" };
    return { status: "On Break", state: "Idle" };
}
exports.agentStatusForMember = agentStatusForMember;
/** `1000@1757576519531.mycountrymobile.com` - the agent name the tier row keys on. */
function agentName(extension, domain) {
    return `${String(extension ?? "").trim()}@${String(domain ?? "").trim()}`;
}
exports.agentName = agentName;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/queueMembership.ts?
}