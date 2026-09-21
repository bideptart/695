"use strict";
/* Moving one person to another office — the DECISION half.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS IS
 *
 * A hand-written CommonJS twin of src/lib/person-transfer.ts (the lane P
 * section of it), so the server and the screen refuse for the same reasons in
 * the same order. The TypeScript is the one that is tested — 185 assertions in
 * tests/person-transfer-test.cjs — and this file is kept line-for-line
 * comparable with it on purpose. If the two ever disagree, the TypeScript wins
 * and this is the file that is wrong.
 *
 * Pure: no database, no express, no imports. Everything it needs is handed in.
 *
 * -----------------------------------------------------------------------------
 * THE HOLE IT CLOSES
 *
 * helpers/adminScope.js already decides WHO an administrator may act on. At
 * `level: 'location'` it reads ONE office — the target's current one:
 *
 *     const site = String(target.site_uuid ?? "").trim();
 *     return scope.location_uuids.includes(site) ? ok : outside_location
 *
 * For every other verb that is the whole question. For a transfer it is half of
 * it: a London admin passes that check on anybody standing in London, and the
 * DESTINATION is never looked at, so they can push a person into an office they
 * have no authority over. `site_uuid` is already on that helper's own
 * GROUP_IDENTITY_FIELDS list, so a GROUP admin is refused outright; the hole is
 * location-scoped admins, and it is in the destination.
 *
 * A transfer is in scope only when BOTH ends are.
 *
 * -----------------------------------------------------------------------------
 * DISPOSITION: FAIL CLOSED
 *
 * Absent input is a refusal, not a shrug. An unreadable scope refuses rather
 * than defaulting to company-wide. A destination whose company nobody
 * established is not assumed to be ours.
 */
Object.defineProperty(exports, "__esModule", { value: true });

/* A marker the patch script greps for, and the only thing in this file that is
   not behaviour. Do not remove it: removing it makes the patch think the file
   is unpatched and apply itself twice. */
const MCM_PERSON_OFFICE_TRANSFER_V1 = true;
exports.MCM_PERSON_OFFICE_TRANSFER_V1 = MCM_PERSON_OFFICE_TRANSFER_V1;

const text = (value) => String(value === null || value === undefined ? "" : value).trim();
const upper = (value) => text(value).toUpperCase();

/* The keys a person's `settings` blob is KNOWN to hold. Fourteen, counted on
   104.194.8.181 over the 4,166 records that have one:

     display_number 4165  group 4165  operational_hours 4165  recording 4165
     role 4165  voicemail_pin 4165  ai_call_monitoring 50  transcription 45
     international_calling 11  away 1  profile_fields 1  ringtone 1
     scim_external_id 1  vm_setting 1

   NOT AN ALLOWLIST, and it must never become one. The rare keys are the
   dangerous ones precisely because they are rare: a key on 4,165 records is
   missed the day it vanishes, a key on ONE record is missed in six months. And
   `international_calling` is the only per-person key the switch reads, so
   erasing it changes who can call abroad for eleven real people.

   A transfer's defence is ABSENCE, not preservation: it never holds this blob,
   and it writes users.site_uuid as a named column, never through a
   full-record path. That is stronger than an allowlist because it cannot go
   out of date when a fifteenth key appears. */
exports.PERSON_SETTINGS_KEYS = [
    "role",
    "group",
    "recording",
    "voicemail_pin",
    "display_number",
    "operational_hours",
    "ai_call_monitoring",
    "transcription",
    "international_calling",
    "away",
    "ringtone",
    "vm_setting",
    "profile_fields",
    "scim_external_id",
];

/** Roles that administer people at all. The same three as helpers/roleGuard.js. */
const ADMIN_SYSTEM_ROLES = ["ADMIN", "MANAGER", "SUB-ADMIN"];

exports.TRANSFER_DENY_MESSAGES = {
    "unresolved-caller": "Your role could not be determined, so nobody was moved. Ask an administrator to check your account.",
    "no-person": "Choose the person to move.",
    "no-destination": "Choose the office to move them to.",
    /* Deliberately the SAME sentence for "not in your company" and "does not
       exist". Two different sentences would let anyone map another company's
       people and offices by watching which one comes back. */
    "wrong-company": "That person or office could not be found.",
    "not-an-admin": "Only an administrator can move somebody to another office.",
    "group-admin-identity": "A group admin can change duty, skills and group membership. Moving a person to another office needs a location admin or the account owner.",
    "supervisor-configures-nothing": "A supervisor watches and helps the people in their groups. Moving a person to another office needs a location admin or the account owner.",
    "scope-unknown": "Your admin scope could not be read, so nobody was moved. Ask the account owner to check it.",
    "scope-covers-nobody": "Your admin scope covers nobody. Ask the account owner to check it.",
    "source-outside-scope": "That person is at a location you do not manage.",
    "destination-outside-scope": "You do not manage that location, so you cannot move anybody into it. Ask the account owner, or an admin for that location.",
    "person-has-no-office": "That person has no location set, so a location admin cannot move them. Set their location first.",
    "own-office": "You cannot move yourself to another office. Ask another administrator to do it.",
    "plan-excludes": "Moving people between offices is not part of this plan.",
    "person-removed": "That person has been removed. Restore them first, then move them.",
    "same-office": "They are already at that office. Nothing to move.",
    "release-not-confirmed": "Moving them to an office in another country takes their number off them, because it cannot be used there. Confirm that first, then move them.",
    "stale-record": "Somebody else changed this person while this was open. Close it, look at where they are now, and move them again if you still want to.",
};

const denyTransfer = (reason, status) => ({
    ok: false,
    status,
    reason,
    message: exports.TRANSFER_DENY_MESSAGES[reason],
});

/** Two offices in the same country? An office with NO country recorded counts
    as the same country as its counterpart, not a different one: the cross-border
    branch costs somebody a working number, and triggering it because a site row
    happens to have a blank country would destroy one over missing reference
    data. */
const sameCountry = (a, b) => {
    const from = upper(a && a.country);
    const to = upper(b && b.country);
    if (!from || !to)
        return true;
    return from === to;
};
exports.sameCountry = sameCountry;

/** The scope's office list, under either name, cleaned. `location_uuids` wins
    when both are present — the same precedence helpers/adminScope.js uses. */
const scopeLocations = (scope) => {
    const primary = scope && Array.isArray(scope.location_uuids) ? scope.location_uuids : null;
    const alias = scope && Array.isArray(scope.site_uuids) ? scope.site_uuids : null;
    const list = primary || alias || [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        const value = text(item);
        if (!value || seen.has(value))
            continue;
        seen.add(value);
        out.push(value);
    }
    return out;
};
exports.scopeLocations = scopeLocations;

const scopeLevelOf = (scope) => text(scope && scope.level).toLowerCase();

/**
 * May this transfer go ahead?
 *
 * The ORDER below is the contract: the answer names the FIRST thing wrong
 * rather than an arbitrary one, and a cross-company probe is refused before
 * anything else in the request is read.
 */
function decideOfficeTransfer(input) {
    const caller = (input && input.caller) || {};
    const person = (input && input.person) || {};
    const destination = input && input.destination;
    const expected = input && input.expected;
    const requirePrecondition = !(input && input.requirePrecondition === false);
    const planAllowsTransfer = !(input && input.planAllowsTransfer === false);

    /* 1. Who is asking. An unresolvable role is refused before anything else is
          read: everything downstream is a question about a role. */
    const role = upper(caller.systemRole);
    if (!role)
        return denyTransfer("unresolved-caller", 403);

    /* 2. What was asked. */
    if (!text(person.uuid))
        return denyTransfer("no-person", 422);
    if (!destination || !text(destination.uuid))
        return denyTransfer("no-destination", 422);

    /* 3. Whose. Both the person AND the office have to belong to the caller's
          company, and both answer with the same sentence. Checked before the
          role rules so that a probe from a signed-in stranger cannot tell an
          existing uuid from an invented one by the wording of the refusal. */
    const company = text(caller.company_uuid);
    if (!company)
        return denyTransfer("wrong-company", 404);
    if (text(person.company_uuid) && text(person.company_uuid) !== company)
        return denyTransfer("wrong-company", 404);
    /* A destination whose company nobody established is not assumed to be ours.
       Guessing here is how a site uuid from another tenant gets written onto a
       person. */
    if (text(destination.company_uuid) !== company)
        return denyTransfer("wrong-company", 404);

    /* 4. The role. */
    if (ADMIN_SYSTEM_ROLES.indexOf(role) === -1) {
        if (role === "SUPERVISOR")
            return denyTransfer("supervisor-configures-nothing", 403);
        return denyTransfer("not-an-admin", 403);
    }

    /* 5. Yourself. Mirrors "nobody changes their own role": an administrator who
          can move themselves can walk into any office on the account. The owner
          is not exempt. */
    if (text(caller.uuid) && text(caller.uuid) === text(person.uuid))
        return denyTransfer("own-office", 403);

    /* 6. Scope. The account owner is never scoped; everybody else is, and an
          unreadable scope is a refusal rather than a default to "company". */
    if (role !== "ADMIN") {
        const scope = caller.scope;
        if (scope === undefined || scope === null)
            return denyTransfer("scope-unknown", 403);

        const level = scopeLevelOf(scope);

        /* A group admin never changes who a person is, and `site_uuid` is on
           adminScope's own GROUP_IDENTITY_FIELDS list. Refused by LEVEL rather
           than by role, so a custom role hanging off SUB-ADMIN is refused by the
           same line. */
        if (level === "group")
            return denyTransfer("group-admin-identity", 403);

        if (level !== "company") {
            if (level !== "location")
                return denyTransfer("scope-unknown", 403);

            const reach = scopeLocations(scope);
            if (reach.length === 0)
                return denyTransfer("scope-covers-nobody", 403);

            const source = text(person.site_uuid);
            if (!source)
                return denyTransfer("person-has-no-office", 403);
            if (reach.indexOf(source) === -1)
                return denyTransfer("source-outside-scope", 403);

            /* THE NEW RULE. adminScope stops one line above this one. */
            if (reach.indexOf(text(destination.uuid)) === -1)
                return denyTransfer("destination-outside-scope", 403);
        }
    }

    /* 7. The plan the company is on. */
    if (!planAllowsTransfer)
        return denyTransfer("plan-excludes", 403);

    /* 8. The state of the person. */
    if (text(person.deleted_at))
        return denyTransfer("person-removed", 409);
    if (text(person.site_uuid) && text(person.site_uuid) === text(destination.uuid))
        return denyTransfer("same-office", 422);

    /* 8b. The money. A cross-border move takes a paid number off the account.
           Checked only when the person actually HAS a number, so two offices
           being in different countries is not on its own a refusal. */
    const leaving = (input && input.source) || null;
    const carrying = ((input && input.numbers) || []).filter((entry) => text(entry && entry.did_number));
    if (carrying.length > 0 && !sameCountry(leaving, destination) && !(input && input.confirmReleaseNumbers)) {
        return denyTransfer("release-not-confirmed", 409);
    }

    /* 9. Freshness. Last, so that a stale request is still told about a refusal
          it would have got anyway — otherwise an admin fixes the staleness and
          only then discovers they were never allowed. */
    if (requirePrecondition) {
        const claimed = text(expected && expected.site_uuid);
        const claimedAt = text(expected && expected.updated_at);
        if (!claimed && !claimedAt)
            return denyTransfer("stale-record", 409);
        if (claimed && claimed !== text(person.site_uuid))
            return denyTransfer("stale-record", 409);
        if (claimedAt && text(person.updated_at) && claimedAt !== text(person.updated_at))
            return denyTransfer("stale-record", 409);
    }

    return { ok: true, status: 200, reason: "allowed", message: "This move can go ahead." };
}
exports.decideOfficeTransfer = decideOfficeTransfer;

/**
 * The write order, and what a half-failure means.
 *
 * The three rows are in one database but they are not one statement. The
 * person's own row is written LAST: a failure part-way then leaves numbers and
 * devices at the new office and the person still at the old one, which reads,
 * correctly, as "the move did not finish" and which repeating the same request
 * completes. The other order leaves a person with no number, which reads as
 * "they have been moved" and is not recoverable by repeating.
 */
exports.TRANSFER_STAGE_ORDER = ["numbers", "devices", "person", "audit"];

function describeTransferFailure(failedAt) {
    if (!failedAt)
        return { changed: true, personMoved: true, retryable: false, message: "They have been moved." };
    if (failedAt === "numbers")
        return { changed: false, personMoved: false, retryable: true, message: "Nothing was moved. Try again." };
    if (failedAt === "devices")
        return {
            changed: true,
            personMoved: false,
            retryable: true,
            message: "Their number was moved but their desk phone was not, so they are still at their old office. Try again and it will finish.",
        };
    if (failedAt === "person")
        return {
            changed: true,
            personMoved: false,
            retryable: true,
            message: "Their number and desk phone were moved but they were not, so they are still at their old office. Try again and it will finish.",
        };
    /* audit: the move itself is done. Refusing to acknowledge a completed move
       because the record of it failed would be worse — the person IS moved. */
    return {
        changed: true,
        personMoved: true,
        retryable: false,
        message: "They have been moved, but it could not be written to the activity log. Tell an administrator, because the move will not appear there.",
    };
}
exports.describeTransferFailure = describeTransferFailure;

/* ---------------------------------------------------------------------------
 * WHAT A TRANSFER WILL DO, LISTED BEFORE IT DOES ANY OF IT (the dry run).
 *
 * Named, never counted. "3 numbers will move" is not something an admin can
 * check. Built from the same inputs the write is built from, so the preview and
 * the write cannot describe different things.
 * ------------------------------------------------------------------------- */
function previewTransfer(input) {
    const person = (input && input.person) || {};
    const to = (input && input.destination) || null;
    const from = (input && input.source) || null;
    const numbers = (input && input.numbers) || [];
    const devices = (input && input.devices) || [];
    const memberships = (input && input.memberships) || [];
    const moving = new Set(((input && input.movingDeviceUuids) || []).map(text).filter(Boolean));

    const toName = text(to && to.name) || "the new office";
    const fromName = text(from && from.name) || "their old office";
    const who = (text(person.first_name) + " " + text(person.last_name)).trim() || text(person.email) || "this person";
    const crossBorder = !sameCountry(from, to);
    const rows = [];

    rows.push({
        kind: "person",
        label: who,
        uuid: text(person.uuid),
        action: "moves",
        note: who + " moves from " + fromName + " to " + toName + ".",
    });

    numbers.forEach((entry) => {
        const label = text(entry && entry.did_number);
        if (!label)
            return;
        rows.push(crossBorder
            ? {
                kind: "number",
                label,
                uuid: label,
                action: "released",
                note: label + " cannot be used at " + toName + " and comes off them. It stays on your bill in your unused numbers.",
            }
            : {
                kind: "number",
                label,
                uuid: label,
                action: "moves",
                note: label + " moves to " + toName + " and keeps its routing, greetings and hours.",
            });
    });

    devices.forEach((device) => {
        const uuid = text(device && device.uuid);
        const label = text(device && device.label) || uuid || "a desk phone";
        rows.push(moving.has(uuid)
            ? {
                kind: "device",
                label,
                uuid,
                action: "moves",
                note: label + " moves to " + toName + " because you said the handset is going too.",
            }
            : {
                kind: "device",
                label,
                uuid,
                action: "left-behind",
                note: label + " stays at " + fromName + ". Reassign it there if somebody else needs it.",
            });
    });

    memberships.forEach((membership) => {
        const uuid = text(membership && membership.uuid);
        const label = text(membership && membership.name) || uuid || "a queue";
        const site = text(membership && membership.site_uuid);
        const elsewhere = Boolean(site) && site !== text(to && to.uuid);
        /* Membership is scoped to the QUEUE, not to an office - QueueAgentModel
           carries no site_uuid - so nothing here is written either way. What the
           admin needs is to be told when the result reads wrong. */
        rows.push({
            kind: "queue",
            label,
            uuid,
            action: "stays",
            note: elsewhere
                ? label + " belongs to " + fromName + ". They stay in it after the move, so they would be answering another office's calls. Take them off it, or move the queue too."
                : label + " is unchanged. Being in a queue does not depend on which office somebody is at.",
        });
    });

    rows.push({
        kind: "history",
        label: "Calls they have already taken",
        uuid: "",
        action: "not-touched",
        note: "Their past calls stay counted at " + fromName + ". Reports for past months do not change.",
    });

    return {
        from: fromName,
        to: toName,
        rows,
        writes: ["users.site_uuid", "did_numbers.site_uuid", "sip_devices.site_uuid"],
        untouched: ["call_history.site_uuid (per-tenant databases)", "queue membership (MongoDB)"],
    };
}
exports.previewTransfer = previewTransfer;

/** Only the resources the write will actually change - what the transaction has
    to cover, and what the audit row has to name. */
exports.previewWrites = (preview) => (preview && preview.rows ? preview.rows : []).filter((row) => row.action === "moves" || row.action === "released");

/* ---------------------------------------------------------------------------
 * THE SENTENCE THAT GOES IN THE RECORD.
 *
 * Not in the documentation - in the row. Somebody opening a per-office report
 * six months from now sees one person's calls split across two offices and has
 * to be able to find out, from the record of the move, that the split is
 * correct and deliberate. Without it they are looking at what appears to be a
 * bug or a half-finished migration, and the most likely next action is somebody
 * "tidying up" historical attribution, which is the one thing that must never
 * happen.
 * ------------------------------------------------------------------------- */
exports.TRANSFER_HISTORY_NOTE = "Calls made before this move keep the office they were made at. Historical reporting was deliberately left unchanged; only calls made after this move count at the new office. This split is correct and is not an unfinished change.";

/* ---------------------------------------------------------------------------
 * IDEMPOTENCY - on the client's own uuid, NEVER on the resulting state.
 *
 * A person already sitting at the destination is indistinguishable from a
 * completed retry. Destination equality cannot tell them apart; only an id the
 * request carries can. The client mints `transfer_request_uuid` once when the
 * dialog opens and resends it unchanged on every retry of that intention.
 *
 * The record lives in company_audit_logs and is written INSIDE the same
 * transaction as the data, so the move cannot exist without the record, nor the
 * record without the move, and a retry arriving after the commit always sees it.
 * ------------------------------------------------------------------------- */
function decideTransferIdempotency(input) {
    const key = text(input && input.transferRequestUuid);
    if (!key) {
        return {
            outcome: "no-key",
            status: 400,
            message: "This move could not be identified, so it was not made. Close it and open it again.",
        };
    }
    if (input && input.priorSucceeded) {
        /* 200, not an error. The caller asked for a state and the state holds;
           that is a success, and the retry did no work. */
        return {
            outcome: "already-done",
            status: 200,
            message: "They have already been moved. Nothing was changed a second time.",
        };
    }
    if (input && input.personAtDestination) {
        return { outcome: "nothing-to-do", status: 422, message: exports.TRANSFER_DENY_MESSAGES["same-office"] };
    }
    return { outcome: "proceed", status: 200, message: "This move can go ahead." };
}
exports.decideTransferIdempotency = decideTransferIdempotency;

/* ---------------------------------------------------------------------------
 * WHEN THE UNDO ITSELF FAILS.
 *
 * The case that actually leaves data wrong. Every other failure ends with the
 * transaction rolled back and nothing changed; this one ends with a partly
 * written transfer and no way to say what state it is in. It must be LOUD, must
 * never be reported as a success, must never tell the admin to try again - a
 * retry on top of an unknown state is how one bad row becomes two - and must
 * name the person, so somebody can go and look.
 * ------------------------------------------------------------------------- */
function reportTransferFailure(failedAt, options) {
    const opts = options || {};
    const base = describeTransferFailure(failedAt);
    const who = text(opts.who) || "that person";

    if (!opts.rollbackFailed) {
        return Object.assign({}, base, {
            needsHumanCheck: false,
            status: failedAt && failedAt !== "audit" ? 500 : 200,
        });
    }
    return {
        changed: true,
        personMoved: false,
        retryable: false,
        needsHumanCheck: true,
        status: 500,
        message: "Moving " + who + " failed part-way through, and undoing it failed as well. Their office, their number and their desk phone may now disagree. Do not try again. Tell an administrator to check " + who + " before anybody else changes them.",
    };
}
exports.reportTransferFailure = reportTransferFailure;
