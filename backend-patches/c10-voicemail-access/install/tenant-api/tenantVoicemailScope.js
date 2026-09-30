"use strict";
/* MCM_VOICEMAIL_SCOPE_V1 - tenant-api's half: the voicemail list filter that
   goes INTO the query, and the per-row check for the routes that fetch or
   destroy one message.

   -------------------------------------------------------------------------
   WHY THE REACH IS NOT A HEADER

   `middlewares/TenantAuthMiddleware.js` takes the caller's company, uuid,
   extension and role straight from request headers with no token check. The
   c2 lane sends the caller's contact-centre reach as another such header,
   because the queue membership lives in MongoDB which tenant-api cannot read.

   Voicemail is different: `ring_groups` is a table in the caller's OWN tenant
   schema, which is the schema this process is already connected to. So this
   module resolves the reach from the DATABASE and adds no new trusted header.
   One less thing taken on trust is worth more than one fewer query.

   The headers it does use - uuid, extension, role - are exactly as trustworthy
   as they already are, no more, and that is why the SAME decision is enforced
   again in default-api, which is the internet-facing service. This is the
   second lock, not the only one.

   -------------------------------------------------------------------------
   THE FILTER IS IN THE QUERY

   `listWhereFor` returns a sequelize `where` fragment that goes in BEFORE
   `findAndCountAll`, not a filter over the page that already came back. A page
   filtered afterwards still counts wrong, still pages wrong, and still put the
   rows on the wire.

   `[]` narrows to NOTHING. Only a company-wide reach gets `null`.

   PURE apart from the one membership query. See tests/voicemail-access-test.cjs. */
Object.defineProperty(exports, "__esModule", { value: true });

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

/* The three columns a voicemail row binds to a mailbox with, in the order the
   live data supports. Measured on 181, 21 Sep 2026: of 798 live voicemail rows
   654 carry vm_target_extension, 165 carry forward_value, NONE carries members. */
var BIND_COLUMNS = ["vm_target_extension", "forward_value", "extension"];

var OWNER_ROLES = ["ADMIN", "SUPER-ADMIN", "OWNER"];

function normaliseRole(role) {
    return str(role).toUpperCase().replace(/[\s_]+/g, "-");
}

/** The caller as the headers give them. Nothing else is read. */
function callerFrom(user) {
    var u = user || {};
    var role = normaliseRole(u.role || u.roles);
    return {
        uuid: str(u.userUuid || u.uuid || u.user_uuid),
        company_uuid: str(u.companyUuid || u.company_uuid),
        extension: str(u.extension),
        role: role,
        reaches_everything: OWNER_ROLES.indexOf(role) !== -1,
    };
}

function parseList(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value;
    var text = str(value);
    if (!text) return [];
    if (text.charAt(0) === "[") {
        try { var parsed = JSON.parse(text); if (Array.isArray(parsed)) return parsed; } catch (error) { /* a comma list, then */ }
    }
    return text.split(",");
}

/** Does a ring_groups row name this caller, by uuid or by extension? */
function rowNamesCaller(row, uuid, extension) {
    var fields = [(row || {}).members, (row || {}).manager];
    for (var f = 0; f < fields.length; f += 1) {
        var items = parseList(fields[f]);
        for (var i = 0; i < items.length; i += 1) {
            var item = items[i];
            var one = item && typeof item === "object" ? str(item.uuid || item.value || item.extension) : str(item);
            if (!one) continue;
            if (uuid && one === uuid) return true;
            if (extension && one === extension) return true;
        }
    }
    return false;
}

/**
 * The mailbox extensions this caller may see messages for.
 * `{ unresolved: true }` when the membership lookup is unavailable, which the
 * filter below turns into "nothing", NOT into "everything".
 */
function reachFromGroups(rows, caller) {
    if (!Array.isArray(rows)) return { unresolved: true, groups: [], mailboxes: [] };
    var groups = [], mailboxes = [];
    for (var i = 0; i < rows.length; i += 1) {
        var row = rows[i];
        if (!rowNamesCaller(row, caller.uuid, caller.extension)) continue;
        var id = str(row.uuid);
        if (id && groups.indexOf(id) === -1) groups.push(id);
        var ext = str(row.extension);
        if (ext && mailboxes.indexOf(ext) === -1) mailboxes.push(ext);
    }
    return { unresolved: false, groups: groups, mailboxes: mailboxes };
}

/**
 * The sequelize `where` fragment for a voicemail list.
 *
 *   null   no narrowing - the caller reaches every mailbox in the company
 *   "none" narrow to nothing
 *   object an Op.or over the three binding columns
 *
 * `Op` is passed in rather than required, so this module stays loadable under
 * plain node in the harness with nothing stubbed.
 */
function listWhereFor(caller, reach, Op) {
    var c = caller || {};
    if (c.reaches_everything === true) return null;
    var r = reach || {};
    if (r.unresolved === true) return "none";

    var seen = Object.create(null), extensions = [];
    var add = function (v) { var s = str(v); if (s && !seen[s]) { seen[s] = true; extensions.push(s); } };
    add(c.extension);
    var mine = Array.isArray(r.mailboxes) ? r.mailboxes : [];
    for (var i = 0; i < mine.length; i += 1) add(mine[i]);

    if (!extensions.length) return "none";

    var or = [];
    for (var j = 0; j < BIND_COLUMNS.length; j += 1) {
        var clause = {};
        clause[BIND_COLUMNS[j]] = Op && Op.in ? { [Op.in]: extensions } : extensions;
        or.push(clause);
    }
    return Op && Op.or ? { [Op.or]: or } : { or: or };
}

/**
 * The per-row answer for `report/history/:uuid`, the call-list delete and the
 * voicemail workflow routes.
 *
 * Only voicemail rows are judged here. A recorded conversation belongs to the
 * c2 lane's guard, which runs on the same routes with its own switch, and this
 * one lets it past untouched rather than answering for it.
 */
function rowAllowed(input) {
    var i = input || {};
    var caller = i.caller || {};
    var row = i.row;
    if (!row) return { ok: false, reason: "no_such_message" };
    if (Number(row.is_voicemail) !== 1) return { ok: true, reason: "not_a_voicemail" };
    if (caller.reaches_everything === true) return { ok: true, reason: "company_admin" };

    var ext = str(caller.extension);
    var reach = i.reach || {};
    if (reach.unresolved === true) return { ok: false, reason: "reach_unresolved" };

    var mine = Array.isArray(reach.mailboxes) ? reach.mailboxes.slice() : [];
    if (ext) mine.push(ext);

    for (var c = 0; c < BIND_COLUMNS.length; c += 1) {
        var value = str(row[BIND_COLUMNS[c]]);
        if (!value) continue;
        for (var m = 0; m < mine.length; m += 1) {
            if (str(mine[m]) === value) return { ok: true, reason: BIND_COLUMNS[c] === "vm_target_extension" ? "own_or_group_mailbox" : "bound_by_" + BIND_COLUMNS[c] };
        }
    }
    /* A row none of whose three columns names a mailbox at all cannot be bound
       to anybody, so it is refused rather than shown. 144 of the 798 live
       messages were in that state when this was written. */
    return { ok: false, reason: "not_your_mailbox" };
}

module.exports = {
    BIND_COLUMNS: BIND_COLUMNS,
    callerFrom: callerFrom,
    parseList: parseList,
    rowNamesCaller: rowNamesCaller,
    reachFromGroups: reachFromGroups,
    listWhereFor: listWhereFor,
    rowAllowed: rowAllowed,
};
