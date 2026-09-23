"use strict";
/* MCM_VOICEMAIL_SCOPE_V1 - who may hear, keep, forward or destroy a voicemail
   message. Pure: no database, no network, no express, no clock.

   -------------------------------------------------------------------------
   WHY THIS EXISTS, MEASURED ON 104.194.8.181 ON 21 SEPTEMBER 2026

   `dist/routers/mediaRoute.js:27` gates media on
   `reports.action.call_recording_listen` only `when` the type is "recording".
   `voicemail` is a separate media type (`helpers/mediaOwnership.js`), so a
   voicemail request takes the `options.when` short-circuit at
   `PermissionGuard.js:129-130` and NO key is evaluated at all. The controller's
   only test is company equality (`MediaController.js:244`), and it then hands
   out a signed URL (`:261`). Same company, same audio.

   Five more routes in `dist/routers/tenantRoute.js` (lines 33, 34, 45, 46 and
   70-72) list, fetch, delete and annotate voicemail rows behind
   AuthMiddleware and nothing else.

   798 voicemail messages were live in 24 tenant schemas when this was written.

   -------------------------------------------------------------------------
   THE TWO GRANTS, AND THE KEY-SPELLING DIVERGENCE

   Configuring a mailbox and listening to it are different rights. Two lanes
   spelled the keys differently and NEITHER spelling is minted in any role tree
   on 181 today (checked: no key containing "voicemail" appears in any
   `RequirePermission)(` call in the deployed router set; the positive control on
   the same grep is `reports.action.call_recording_listen`, which proves a
   "listen" verb is expressible there).

       C10  voicemail.action.mailbox_listen / mailbox_configure
       C2   voicemail.action.listen         / configure

   Both are valid `permissionTree.js` paths. This module accepts EITHER as the
   same grant so that whichever the role migration mints, the guard agrees with
   it. That is not a weakening - the two strings name one right - but it is a
   divergence somebody must close, and it is written up in the README.

   -------------------------------------------------------------------------
   A LIST IS NOT A GRANT AND A GRANT IS NOT A LIST

   A key with no list lets one contact-centre administrator hear every
   department's messages. A list with no key lets anybody named hear them
   whatever their role says. A GROUP mailbox needs the mailbox to name you, OR
   the listen grant plus membership reach that covers that group. Your OWN
   mailbox needs neither. */
Object.defineProperty(exports, "__esModule", { value: true });

/* ---------------------------------------------------------------- */
/* The switch: report first, enforce when the owner's developer flips it */
/* ---------------------------------------------------------------- */

var MODE_ENV = "VOICEMAIL_SCOPE_ENFORCE";

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };
var lower = function (v) { return str(v).toLowerCase(); };

/* Anything that is not exactly "enforce" reports. Same semantics as
   RECORDING_SCOPE_ENFORCE: an unset or misspelt value must never silently start
   refusing customers. */
function scopeMode(env) {
    return lower((env || {})[MODE_ENV]) === "enforce" ? "enforce" : "report";
}

/* ---------------------------------------------------------------- */
/* Keys                                                              */
/* ---------------------------------------------------------------- */

var LISTEN_KEYS = ["voicemail.action.mailbox_listen", "voicemail.action.listen"];
var CONFIGURE_KEYS = ["voicemail.action.mailbox_configure", "voicemail.action.configure"];
var DELETE_KEYS = ["voicemail.action.mailbox_delete", "voicemail.action.delete"];

/* The capability a client feature-detects on. Advertised only when this module
   is installed AND the mode is enforce, because a list that is logged about is
   not a list that is obeyed. */
var CAPABILITY = "voicemail_listen_grant";

/* ---------------------------------------------------------------- */
/* Actions                                                           */
/* ---------------------------------------------------------------- */

/* Everything a person can do to a message that already exists. `configure` is
   deliberately NOT here: it is a grant, not an action on a message. */
var ACTIONS = ["list", "listen", "download", "mark_read", "forward", "transcribe", "delete"];

/* Every one of these needs listening access. Reading a message's text, sending
   it on and marking it read all reveal or move its content. */
var LISTEN_CLASS = ["list", "listen", "download", "mark_read", "forward", "transcribe"];

var DENY = {
    configure_not_listen:
        "Setting up a mailbox and listening to its messages are two different permissions. You have one of them, not the other.",
    not_your_mailbox: "You can only open messages in a mailbox you are named on.",
    not_your_office: "That mailbox is not at one of the offices you administer.",
    no_such_message: "We could not find a message for that file, so it was not opened.",
    mailbox_unresolved: "We could not tell which mailbox that message is in, so it was not opened.",
    reach_unresolved: "We could not tell which teams you are in, so it was not opened.",
    delete_needs_grant: "Deleting a voicemail message needs a separate permission from listening to it.",
    unknown_action: "That is not something that can be done to a voicemail message.",
};

var HOLD_MESSAGE = function (name) {
    return "This message is under a legal hold" + (name ? " (" + name + ")" : "") + " and cannot be deleted by anyone.";
};

/* ---------------------------------------------------------------- */
/* Binding a message ROW to a MAILBOX                                */
/* ---------------------------------------------------------------- */

/* Measured on 181: of 798 live voicemail rows, 654 carry vm_target_extension,
   165 carry forward_value and NOT ONE carries members. So the order below is the
   order the data actually supports, and a row that satisfies none of the three
   is UNRESOLVED - which fails closed rather than reading as "nobody's". */
function mailboxExtensionOfRow(row) {
    var r = row || {};
    var target = str(r.vm_target_extension);
    if (target) return { extension: target, source: "vm_target_extension", unresolved: false };
    var forwarded = str(r.forward_value);
    if (forwarded && /^\d{1,10}$/.test(forwarded)) return { extension: forwarded, source: "forward_value", unresolved: false };
    var extension = str(r.extension);
    if (extension) return { extension: extension, source: "extension", unresolved: false };
    return { extension: "", source: null, unresolved: true };
}

/* Is this call row a voicemail message rather than a recorded conversation? */
var VOICEMAIL_FORWARD_TYPES = ["VOICEMAIL", "VOICEMAILGROUP"];
function isVoicemailRow(row) {
    var r = row || {};
    if (Number(r.is_voicemail) === 1) return true;
    return VOICEMAIL_FORWARD_TYPES.indexOf(str(r.forward_type).toUpperCase()) !== -1;
}

/* ---------------------------------------------------------------- */
/* The caller                                                        */
/* ---------------------------------------------------------------- */

function reachesEverything(caller) {
    var c = caller || {};
    return c.is_account_owner === true || (c.is_admin === true && c.admin_office_ids === "ALL");
}

/* An administrator whose reach the owner narrowed to named offices. */
function officeScopedAdmin(caller) {
    var c = caller || {};
    if (c.is_admin !== true) return null;
    var scope = c.admin_office_ids;
    if (!Array.isArray(scope)) return null;
    var clean = [];
    for (var i = 0; i < scope.length; i += 1) { var s = str(scope[i]); if (s && clean.indexOf(s) === -1) clean.push(s); }
    return clean.length ? clean : null;
}

/* A grant object may arrive keyed by either lane's spelling, or as a flat
   { listen, configure, delete }. All three shapes read the same here. */
function holds(grant, keys, shortName) {
    var g = grant || {};
    if (g[shortName] === true) return true;
    for (var i = 0; i < keys.length; i += 1) { if (g[keys[i]] === true) return true; }
    return false;
}
var mayListenKey = function (grant) { return holds(grant, LISTEN_KEYS, "listen"); };
var mayConfigureKey = function (grant) { return holds(grant, CONFIGURE_KEYS, "configure"); };
var mayDeleteKey = function (grant) { return holds(grant, DELETE_KEYS, "delete"); };

/* ---------------------------------------------------------------- */
/* The mailbox                                                       */
/* ---------------------------------------------------------------- */

/* Is this mailbox the caller's own? Two independent answers, either is enough:
   the extension matches, or the mailbox names them as its owner. */
function isOwnMailbox(mailbox, caller) {
    var m = mailbox || {}, c = caller || {};
    if (m.unresolved === true) return false;
    var ext = str(c.extension);
    if (ext && str(m.extension) === ext) return true;
    var uuid = str(c.uuid);
    if (uuid && str(m.owner_uuid) === uuid) return true;
    return false;
}

/* A mailbox with no single human owner: a department, a contact centre, an
   office main line, an un-owned number. `kind` is set by the server-side
   resolver; an absent owner_uuid is the fallback reading. */
function isGroupMailbox(mailbox) {
    var m = mailbox || {};
    if (str(m.kind).toLowerCase() === "group") return true;
    if (str(m.kind).toLowerCase() === "person") return false;
    return !str(m.owner_uuid);
}

/* The mailbox's own "who may listen" list - C10's settings.voicemail_pin.listeners. */
function listenerListNames(mailbox, callerUuid) {
    var list = (mailbox || {}).listeners;
    var uuid = str(callerUuid);
    if (!uuid || !Array.isArray(list)) return false;
    for (var i = 0; i < list.length; i += 1) { if (str(list[i]) === uuid) return true; }
    return false;
}

/* Does the caller's SERVER-RESOLVED reach cover this mailbox's group? Reach is
   membership, resolved from the database. Nothing here reads a request body. */
function reachCovers(reach, mailbox) {
    var r = reach || {}, m = mailbox || {};
    if (r.unresolved === true) return false;
    var groupId = str(m.group_id);
    var groups = Array.isArray(r.groups) ? r.groups : [];
    for (var i = 0; i < groups.length; i += 1) { if (groupId && str(groups[i]) === groupId) return true; }
    var ext = str(m.extension);
    var boxes = Array.isArray(r.mailboxes) ? r.mailboxes : [];
    for (var j = 0; j < boxes.length; j += 1) { if (ext && str(boxes[j]) === ext) return true; }
    return false;
}

/* ---------------------------------------------------------------- */
/* The decision                                                      */
/* ---------------------------------------------------------------- */

var refuse = function (reason, message, status) {
    return { ok: false, reason: reason, message: message, status: status || 403 };
};
var allow = function (reason) { return { ok: true, reason: reason, status: 200 }; };

/**
 * May this caller do `action` to this message?
 *
 *   caller   axes from req.auth only
 *   action   one of ACTIONS
 *   mailbox  resolved server-side: extension, kind, owner_uuid, site_uuid,
 *            group_id, listeners, unresolved
 *   reach    server-resolved membership: { unresolved, groups, mailboxes }
 *   grant    what the role tree answered
 *   hold     { held: bool, name: string } - a legal hold on this message
 *   rowFound false when the file matched no message row
 */
function decideVoicemailAccess(input) {
    var i = input || {};
    var caller = i.caller || {};
    var action = lower(i.action);
    var mailbox = i.mailbox || {};
    var grant = i.grant || null;

    if (ACTIONS.indexOf(action) === -1) return refuse("unknown_action", DENY.unknown_action);

    /* A legal hold beats everyone, including the account owner. It is checked
       FIRST so that the answer does not depend on who is asking, and it answers
       409 rather than 403: the request is understood and refused on the state of
       the thing, not on the identity of the caller. */
    if (action === "delete") {
        var hold = i.hold || {};
        if (hold.held === true) {
            return { ok: false, reason: "legal_hold", message: HOLD_MESSAGE(str(hold.name)), status: 409, hold: str(hold.name) || null };
        }
    }

    /* A file that matches no row, or a row whose mailbox cannot be named, is
       refused. "We do not know" must never read as "go ahead". */
    if (i.rowFound === false) return refuse("no_such_message", DENY.no_such_message);
    if (mailbox.unresolved === true) return refuse("mailbox_unresolved", DENY.mailbox_unresolved);

    var own = isOwnMailbox(mailbox, caller);
    var everything = reachesEverything(caller);

    /* Deleting is a second right, always. Listening to a message never implies
       being allowed to destroy it - not even your own. The owner and a
       company-wide administrator hold every key (PermissionGuard.js:13), so this
       only bites ordinary roles, and only once the key is minted. */
    if (action === "delete" && !everything && !mayDeleteKey(grant)) {
        return refuse("delete_needs_grant", DENY.delete_needs_grant);
    }

    /* Your own mailbox is yours to hear, whatever your role says. */
    if (own) return allow("own_mailbox");

    /* The account owner and a company-wide administrator reach every mailbox in
       their own company. Tenant isolation is the caller's company_uuid, which the
       route checks before this module is ever consulted. */
    if (everything) return allow(caller.is_account_owner === true ? "account_owner" : "company_admin");

    /* Named on the mailbox itself. This is C10's list, and this line is the
       whole point of the lane: until now it was recorded and never read. */
    if (listenerListNames(mailbox, caller.uuid)) return allow("listener_list");

    /* An office-scoped administrator reaches the mailboxes AT THEIR OFFICES and
       nowhere else, and still needs the listen grant to use that reach. */
    var offices = officeScopedAdmin(caller);
    if (offices) {
        if (offices.indexOf(str(mailbox.site_uuid)) === -1) return refuse("not_your_office", DENY.not_your_office);
        if (!mayListenKey(grant)) {
            return mayConfigureKey(grant)
                ? refuse("configure_not_listen", DENY.configure_not_listen)
                : refuse("not_your_mailbox", DENY.not_your_mailbox);
        }
        return allow("office_admin");
    }

    /* Holding configure and not listen is the single most common over-grant in
       this area, so it gets its own reason and its own sentence rather than a
       flat "no". */
    if (!mayListenKey(grant)) {
        return mayConfigureKey(grant)
            ? refuse("configure_not_listen", DENY.configure_not_listen)
            : refuse("not_your_mailbox", DENY.not_your_mailbox);
    }

    /* A group mailbox: the grant plus membership reach that covers it. A reach
       that could not be resolved refuses rather than reading as "reaches
       nothing", which would refuse the attack and the control alike and look
       like a working guard. */
    if (isGroupMailbox(mailbox)) {
        if ((i.reach || {}).unresolved === true) return refuse("reach_unresolved", DENY.reach_unresolved);
        if (reachCovers(i.reach, mailbox)) return allow("membership");
        return refuse("not_your_mailbox", DENY.not_your_mailbox);
    }

    /* Somebody else's PERSONAL mailbox. The listen grant alone is not a key to
       every colleague's messages; the mailbox has to name you, and that was
       tested above. */
    return refuse("not_your_mailbox", DENY.not_your_mailbox);
}

/* ---------------------------------------------------------------- */
/* Lists are narrowed IN THE QUERY, never after the page comes back   */
/* ---------------------------------------------------------------- */

/* null   = no narrowing (the caller reaches every mailbox in the company)
   "none" = narrow to nothing
   object = the extensions this caller may see messages for

   An empty list must never mean everything. */
function voicemailListFilter(caller, reach) {
    var c = caller || {};
    if (reachesEverything(c)) return null;
    var r = reach || {};
    if (r.unresolved === true) return "none";

    var seen = Object.create(null), extensions = [];
    var add = function (v) { var s = str(v); if (s && !seen[s]) { seen[s] = true; extensions.push(s); } };

    add(c.extension);
    var mine = Array.isArray(r.mailboxes) ? r.mailboxes : [];
    for (var i = 0; i < mine.length; i += 1) add(mine[i]);

    if (!extensions.length) return "none";
    /* The three columns a voicemail row binds to a mailbox with, in the order the
       live data supports. The caller of this builds the OR from these. */
    return { columns: ["vm_target_extension", "forward_value", "extension"], extensions: extensions };
}

/* ---------------------------------------------------------------- */
/* The one line report mode writes                                   */
/* ---------------------------------------------------------------- */

/* Caller and reason, never the audio, never the message text. */
function refusalLine(context) {
    var c = context || {};
    return JSON.stringify({
        guard: "voicemailScope",
        mode: c.mode || "report",
        outcome: "failure",
        user: str(c.user) || null,
        company: str(c.company) || null,
        action: str(c.action) || null,
        reason: str(c.reason) || null,
        mailbox: str(c.mailbox) || null,
        route: str(c.route) || null,
        call_uuid: str(c.call_uuid) || null,
    });
}

module.exports = {
    MODE_ENV: MODE_ENV,
    CAPABILITY: CAPABILITY,
    LISTEN_KEYS: LISTEN_KEYS,
    CONFIGURE_KEYS: CONFIGURE_KEYS,
    DELETE_KEYS: DELETE_KEYS,
    ACTIONS: ACTIONS,
    LISTEN_CLASS: LISTEN_CLASS,
    DENY: DENY,
    HOLD_MESSAGE: HOLD_MESSAGE,
    scopeMode: scopeMode,
    mailboxExtensionOfRow: mailboxExtensionOfRow,
    isVoicemailRow: isVoicemailRow,
    reachesEverything: reachesEverything,
    officeScopedAdmin: officeScopedAdmin,
    mayListenKey: mayListenKey,
    mayConfigureKey: mayConfigureKey,
    mayDeleteKey: mayDeleteKey,
    isOwnMailbox: isOwnMailbox,
    isGroupMailbox: isGroupMailbox,
    listenerListNames: listenerListNames,
    reachCovers: reachCovers,
    decideVoicemailAccess: decideVoicemailAccess,
    voicemailListFilter: voicemailListFilter,
    refusalLine: refusalLine,
};
