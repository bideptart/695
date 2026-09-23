"use strict";
/* MCM_RECORDING_SCOPE_V1 - who may hear, download or destroy a call recording.
   Pure: no database, no network, no express. The mirror of the website's
   src/lib/account-role-model.ts; tests/recordings-scope-test.cjs drives both
   against one table so they cannot drift. Shipped to default-api as
   helpers/recordingScope.js and to tenant-api as utils/recordingScope.js. */
Object.defineProperty(exports, "__esModule", { value: true });

/* Measured on 181, 21 Sep 2026: call_history has no queue_uuid in any of 83
   tenant schemas. A call names its contact centre with this pair instead. */
var QUEUE_CALL_FORWARD_TYPE = "QUEUE";
var VOICEMAIL_FORWARD_TYPES = ["VOICEMAIL", "VOICEMAILGROUP"];

var OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

/* A contact centre is a 24-hex Mongo _id; a department is a dashed uuid. */
var isGroupIdLike = function (v) { var s = str(v); return OBJECT_ID_RE.test(s) || UUID_RE.test(s); };

var cleanQueueIds = function (list) {
    if (!Array.isArray(list)) return [];
    var seen = Object.create(null), out = [];
    for (var i = 0; i < list.length; i += 1) {
        var s = str(list[i]);
        if (s && isGroupIdLike(s) && !seen[s]) { seen[s] = true; out.push(s); }
    }
    return out;
};

/* ---------------------------------------------------------------- */
/* The switch: report first, enforce when the owner's developer flips it */
/* ---------------------------------------------------------------- */

var MODE_ENV = "RECORDING_SCOPE_ENFORCE";

/* Anything that is not exactly "enforce" reports. An unset or misspelt value
   must never silently start refusing customers. */
function scopeMode(env) {
    var raw = str((env || {})[MODE_ENV]).toLowerCase();
    return raw === "enforce" ? "enforce" : "report";
}

/* ---------------------------------------------------------------- */
/* The where-clause for a LIST, built server-side and applied IN THE QUERY */
/* ---------------------------------------------------------------- */

/* null = no narrowing (company-wide reach only); "none" = narrow to nothing.
   [] must never mean everything. */
function recordingQueueFilter(queueIds) {
    if (queueIds === null || queueIds === undefined) return null;
    var clean = cleanQueueIds(queueIds);
    if (!clean.length) return "none";
    return { forward_type: QUEUE_CALL_FORWARD_TYPE, forward_value: clean };
}

var SCOPE_ALL = "all";
var SCOPE_QUEUES = "queues";
var SCOPE_OWN = "own";
var SCOPE_NONE = "none";

/* The three-tier answer the list endpoints need. `reach` is resolved from
   membership on the server; nothing here reads a queue list from a request. */
function listScopeFor(caller, reach) {
    var c = caller || {};
    if (c.is_account_owner === true) return { scope: SCOPE_ALL, reason: "account_owner", queues: null };
    if (c.is_admin === true && c.admin_office_ids === "ALL") return { scope: SCOPE_ALL, reason: "company_admin", queues: null };
    if (reach && reach.unresolved === true) return { scope: SCOPE_NONE, reason: "reach_unresolved", queues: [] };
    var queues = cleanQueueIds((reach || {}).queues);
    var extension = str(c.extension);
    if (queues.length) return { scope: SCOPE_QUEUES, reason: "membership", queues: queues };
    if (extension) return { scope: SCOPE_OWN, reason: "own_calls", queues: [] };
    return { scope: SCOPE_NONE, reason: "no_extension", queues: [] };
}

/* ---------------------------------------------------------------- */
/* The per-row decision for PLAY, DOWNLOAD and DELETE                 */
/* ---------------------------------------------------------------- */

var RECORDING_ACTIONS = ["list", "play", "download", "delete"];

var RECORDING_DENY_MESSAGES = {
    not_your_queue: "That call is not in a contact centre you look after.",
    not_your_call: "You can only open recordings of your own calls.",
    role_may_not: "Your role does not allow this.",
    queue_unresolved: "We could not tell which contact centre that call is in, so it was not opened.",
    no_such_call: "We could not find a call for that recording, so it was not opened.",
    delete_is_admin_only: "Only an account owner or a company administrator can delete a call recording.",
};

/* Is this row the caller's own call? The four ways a person appears on a row,
   the same four the live dist already uses for scope "own". */
function isOwnCallRow(row, extension) {
    var ext = str(extension);
    if (!ext) return false;
    var r = row || {};
    if (str(r.extension) === ext) return true;
    if (str(r.destination_number) === ext) return true;
    if (str(r.forward_value) === ext) return true;
    var members = r.members;
    if (typeof members === "string") {
        var parts = members.split(",");
        for (var i = 0; i < parts.length; i += 1) { if (str(parts[i]) === ext) return true; }
    } else if (Array.isArray(members)) {
        for (var j = 0; j < members.length; j += 1) { if (str(members[j]) === ext) return true; }
    }
    return false;
}

function reachesEverything(caller) {
    var c = caller || {};
    return c.is_account_owner === true || (c.is_admin === true && c.admin_office_ids === "ALL");
}

/**
 * May this caller do `action` to the call on `row`?
 * `reach.queues` is the server-resolved list of contact centres the caller may
 * LISTEN to. It is never read from the request.
 */
function decideRecordingAccess(input) {
    var i = input || {};
    var caller = i.caller || {};
    var action = str(i.action).toLowerCase() || "play";
    var row = i.row;

    if (reachesEverything(caller)) {
        return { ok: true, reason: caller.is_account_owner === true ? "account_owner" : "company_admin" };
    }
    /* Destroying a call record is admin-level and nothing else grants it. */
    if (action === "delete") {
        return { ok: false, reason: "role_may_not", message: RECORDING_DENY_MESSAGES.delete_is_admin_only };
    }
    if (i.rowUnresolved === true) {
        return { ok: false, reason: "queue_unresolved", message: RECORDING_DENY_MESSAGES.queue_unresolved };
    }
    if (!row) {
        return { ok: false, reason: "no_such_call", message: RECORDING_DENY_MESSAGES.no_such_call };
    }
    /* Your own call is yours to hear, whatever your role. */
    if (isOwnCallRow(row, caller.extension)) return { ok: true, reason: "own_call" };

    var reach = i.reach || {};
    if (reach.unresolved === true) {
        return { ok: false, reason: "queue_unresolved", message: RECORDING_DENY_MESSAGES.queue_unresolved };
    }
    var mine = cleanQueueIds(reach.queues);
    if (!mine.length) {
        return { ok: false, reason: "not_your_call", message: RECORDING_DENY_MESSAGES.not_your_call };
    }
    var type = str(row.forward_type).toUpperCase();
    var value = str(row.forward_value);
    if (type !== QUEUE_CALL_FORWARD_TYPE || !value || mine.indexOf(value) === -1) {
        return { ok: false, reason: "not_your_queue", message: RECORDING_DENY_MESSAGES.not_your_queue };
    }
    return { ok: true, reason: "membership" };
}

/* ---------------------------------------------------------------- */
/* Voicemail: configure and listen are two grants, never one          */
/* ---------------------------------------------------------------- */

var MAILBOX_CONFIGURE_KEY = "voicemail.action.configure";
var MAILBOX_LISTEN_KEY = "voicemail.action.listen";

var MAILBOX_DENY_MESSAGE =
    "Setting up a mailbox and listening to its messages are two different permissions. You have one of them, not the other.";

/* Holding configure never implies listen, and the reverse. A person's OWN
   mailbox is always theirs to hear. */
function decideMailboxAccess(input) {
    var i = input || {};
    var action = str(i.action).toLowerCase();
    if (action !== "configure" && action !== "listen") {
        return { ok: false, reason: "no_grant", message: MAILBOX_DENY_MESSAGE };
    }
    if (reachesEverything(i.caller)) return { ok: true, reason: "company_admin" };
    if (action === "listen" && i.isOwnMailbox === true) return { ok: true, reason: "own_mailbox" };
    var grant = i.grant || {};
    if (grant[action] === true) return { ok: true, reason: "grant" };
    return { ok: false, reason: "no_grant", message: MAILBOX_DENY_MESSAGE };
}

/* Is this call row a voicemail message rather than a recorded conversation? */
function isVoicemailRow(row) {
    var r = row || {};
    if (Number(r.is_voicemail) === 1) return true;
    return VOICEMAIL_FORWARD_TYPES.indexOf(str(r.forward_type).toUpperCase()) !== -1;
}

/* The one line the report-mode log writes. Caller and reason, never the file. */
function refusalLine(context) {
    var c = context || {};
    return JSON.stringify({
        guard: "recordingScope",
        mode: c.mode || "report",
        outcome: "failure",
        user: str(c.user) || null,
        company: str(c.company) || null,
        action: str(c.action) || null,
        reason: str(c.reason) || null,
        route: str(c.route) || null,
        call_uuid: str(c.call_uuid) || null,
    });
}

module.exports = {
    MODE_ENV: MODE_ENV,
    QUEUE_CALL_FORWARD_TYPE: QUEUE_CALL_FORWARD_TYPE,
    VOICEMAIL_FORWARD_TYPES: VOICEMAIL_FORWARD_TYPES,
    MAILBOX_CONFIGURE_KEY: MAILBOX_CONFIGURE_KEY,
    MAILBOX_LISTEN_KEY: MAILBOX_LISTEN_KEY,
    MAILBOX_DENY_MESSAGE: MAILBOX_DENY_MESSAGE,
    RECORDING_ACTIONS: RECORDING_ACTIONS,
    RECORDING_DENY_MESSAGES: RECORDING_DENY_MESSAGES,
    SCOPE_ALL: SCOPE_ALL, SCOPE_QUEUES: SCOPE_QUEUES, SCOPE_OWN: SCOPE_OWN, SCOPE_NONE: SCOPE_NONE,
    isGroupIdLike: isGroupIdLike,
    cleanQueueIds: cleanQueueIds,
    scopeMode: scopeMode,
    recordingQueueFilter: recordingQueueFilter,
    listScopeFor: listScopeFor,
    isOwnCallRow: isOwnCallRow,
    isVoicemailRow: isVoicemailRow,
    reachesEverything: reachesEverything,
    decideRecordingAccess: decideRecordingAccess,
    decideMailboxAccess: decideMailboxAccess,
    refusalLine: refusalLine,
};
