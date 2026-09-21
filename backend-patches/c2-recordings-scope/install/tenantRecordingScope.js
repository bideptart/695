"use strict";
/* MCM_RECORDING_SCOPE_V1 - the tenant-api half: the WHERE clause that narrows a
   recording or voicemail list IN THE QUERY, the single-row binding lookup, and
   the per-row check for the by-uuid and delete endpoints.
   The three-tier reach arrives from default-api in headers, beside the
   x-user-role header TenantAuthMiddleware already trusts. */
Object.defineProperty(exports, "__esModule", { value: true });

var scope = require("./recordingScope");

/* Injected so the decision can be driven without sequelize installed. */
var SQ = null;
try { SQ = require("sequelize"); } catch (error) { SQ = null; }

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

var REACH_HEADER = "x-user-queue-reach";
var REACH_STATE_HEADER = "x-user-queue-reach-state";

/* default-api resolves the reach from MongoDB and sends it; "unresolved" means
   the lookup failed there and this service must not widen anybody. */
function reachFromHeaders(headers) {
    var h = headers || {};
    var state = str(h[REACH_STATE_HEADER]).toLowerCase();
    if (state === "unresolved") return { unresolved: true, queues: [] };
    if (state !== "resolved") return { unresolved: true, queues: [] };
    var raw = str(h[REACH_HEADER]);
    return { unresolved: false, queues: raw ? scope.cleanQueueIds(raw.split(",")) : [] };
}

/* req.user as TenantAuthMiddleware builds it, in the shape the decision wants. */
function callerFromUser(user) {
    var u = user || {};
    var role = str(u.roles || u.role).toUpperCase();
    return {
        uuid: str(u.userUuid || u.uuid),
        company_uuid: str(u.companyUuid || u.company_uuid),
        extension: str(u.extension),
        is_account_owner: u.is_account_owner === true,
        is_admin: role === "ADMIN",
        admin_office_ids: role === "ADMIN" ? "ALL" : [],
    };
}

/**
 * The where fragment for a LIST, as an array of OR branches, or the string
 * "none" when the caller reaches nothing, or null for no narrowing.
 * Built from the server-resolved reach, never from the request body.
 */
function listWhereFor(caller, reach, sq) {
    var s = sq || SQ;
    var answer = scope.listScopeFor(caller, reach);
    if (answer.scope === scope.SCOPE_ALL) return null;
    if (answer.scope === scope.SCOPE_NONE) return "none";

    var extension = str((caller || {}).extension);
    var branches = [];
    if (extension && s) {
        branches.push(s.Sequelize.where(s.fn("FIND_IN_SET", extension, s.col("members")), { [s.Op.gt]: 0 }));
        branches.push({ extension: extension });
        branches.push({ destination_number: extension });
        branches.push({ forward_value: extension });
    }
    if (answer.scope === scope.SCOPE_QUEUES) {
        var filter = scope.recordingQueueFilter(answer.queues);
        if (filter && filter !== "none" && s) {
            branches.push({ forward_type: filter.forward_type, forward_value: { [s.Op.in]: filter.forward_value } });
        }
    }
    if (!branches.length) return "none";
    return branches;
}

/* What the where clause narrows to, as plain data. Lets the harness assert the
   query shape without a database. */
function listScopeSummary(caller, reach) {
    var answer = scope.listScopeFor(caller, reach);
    return {
        scope: answer.scope,
        reason: answer.reason,
        queues: answer.queues === null ? null : (answer.queues || []).slice(),
        extension: str((caller || {}).extension) || null,
    };
}

/**
 * The call row a media file name belongs to. `undefined` when the lookup
 * throws - not the same as "no such row".
 */
function recordingRowFor(CallsHistory, fileName, sq) {
    var s = sq || SQ;
    var file = str(fileName);
    if (!CallsHistory || !file || !s) return Promise.resolve(undefined);
    return CallsHistory.findOne({
        where: { [s.Op.or]: [{ recording_file: file }, { transcript_file: file }] },
        attributes: [
            "sipcall_id", "accountcode", "extension", "destination_number",
            "forward_type", "forward_value", "members", "is_voicemail", "recording_file",
        ],
    })
        .then(function (row) { return row ? shapeRow(row) : null; })
        .catch(function () { return undefined; });
}

/* One shape for both lookups: the binding facts the decision reads, and
   nothing else. No audio, no URL, no caller details. */
function shapeRow(row) {
    var v = row.dataValues || row;
    return {
        sipcall_id: str(v.sipcall_id),
        accountcode: str(v.accountcode),
        extension: str(v.extension),
        destination_number: str(v.destination_number),
        forward_type: str(v.forward_type),
        forward_value: str(v.forward_value),
        members: v.members === null || v.members === undefined ? "" : String(v.members),
        is_voicemail: Number(v.is_voicemail) === 1 ? 1 : 0,
    };
}

/* The SAME lookup, asked by call uuid instead of by file name. The AI recap
   endpoints name a call, not a file; the row that decides is the same row. */
function recordingRowForCall(CallsHistory, callUuid) {
    var uuid = str(callUuid);
    if (!CallsHistory || !uuid) return Promise.resolve(undefined);
    return CallsHistory.findOne({
        where: { sipcall_id: uuid },
        attributes: [
            "sipcall_id", "accountcode", "extension", "destination_number",
            "forward_type", "forward_value", "members", "is_voicemail", "recording_file",
        ],
    })
        .then(function (row) { return row ? shapeRow(row) : null; })
        .catch(function () { return undefined; });
}

/* The per-row check the by-uuid and delete endpoints need. */
function guardRow(caller, reach, row, action) {
    if (scope.isVoicemailRow(row)) {
        return scope.decideMailboxAccess({
            caller: caller,
            action: action === "delete" ? "configure" : "listen",
            grant: null,
            isOwnMailbox: scope.isOwnCallRow(row, (caller || {}).extension),
        });
    }
    return scope.decideRecordingAccess({
        caller: caller,
        action: action,
        row: row,
        rowUnresolved: row === undefined,
        reach: reach,
    });
}

/* Report mode logs and lets through; enforce mode refuses. One place so the
   three tenant call sites cannot drift. */
function applyMode(decision, context) {
    var mode = scope.scopeMode(process.env);
    if (decision.ok) return { refuse: false, mode: mode };
    var line = scope.refusalLine({
        mode: mode,
        user: (context && context.user) || null,
        company: (context && context.company) || null,
        action: (context && context.action) || null,
        reason: decision.reason,
        route: (context && context.route) || null,
        call_uuid: (context && context.call_uuid) || null,
    });
    if (mode !== "enforce") {
        console.warn("recordingScope: report mode, would have refused " + line);
        return { refuse: false, mode: mode, line: line };
    }
    console.error("recordingScope: " + line);
    return { refuse: true, mode: mode, line: line, message: decision.message };
}

module.exports = {
    REACH_HEADER: REACH_HEADER,
    REACH_STATE_HEADER: REACH_STATE_HEADER,
    reachFromHeaders: reachFromHeaders,
    callerFromUser: callerFromUser,
    listWhereFor: listWhereFor,
    listScopeSummary: listScopeSummary,
    recordingRowFor: recordingRowFor,
    recordingRowForCall: recordingRowForCall,
    guardRow: guardRow,
    applyMode: applyMode,
    scope: scope,
};
