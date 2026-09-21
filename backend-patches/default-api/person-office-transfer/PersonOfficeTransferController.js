"use strict";
/* Moving one person to another office — the endpoint.
 *
 * POST /api/user/office-transfer/:uuid
 *
 * -----------------------------------------------------------------------------
 * WHY THIS IS ITS OWN FILE AND NOT A FIELD ON /api/user/update
 *
 * `UserController.update` destructures ten keys and `site_uuid` is not one of
 * them, so today the Location dropdown posts an office the server reads and
 * discards, and still answers "User details updated successfully". Adding the
 * eleventh key to that destructure would make the office save — and would give
 * this platform a transfer with no authorization of the destination, no audit
 * entry, and no transaction across the three rows an office actually lives in.
 * Moving somebody between offices is an ACTION, not a profile field, and it is
 * built as one here.
 *
 * It also means `UserController.js` is not touched by this change at all.
 *
 * -----------------------------------------------------------------------------
 * WHAT IT WRITES, AND WHAT IT DELIBERATELY DOES NOT
 *
 *   users.site_uuid          central mycountrymobile_db   WRITTEN
 *   did_numbers.site_uuid    central mycountrymobile_db   WRITTEN
 *   sip_devices.site_uuid    central mycountrymobile_db   WRITTEN
 *   company_audit_logs       central mycountrymobile_db   WRITTEN
 *   call_history.site_uuid   the 83 per-tenant databases  NOT WRITTEN
 *   queue membership         MongoDB                      NOT WRITTEN
 *
 * The first four are in ONE database and go in ONE transaction. The audit row
 * is inside it on purpose: the AuditTrail middleware writes after `res.finish`
 * and does not await, so an audit row written that way is not a ledger — two
 * requests milliseconds apart could both find nothing, which is exactly what
 * the idempotency check must not do. Written in the transaction, it is
 * impossible to move the person without the record or to have the record
 * without the move. This route is therefore deliberately NOT added to
 * PEOPLE_RULES: it writes its own entry, and the middleware would double it.
 *
 * `call_history` is excluded because history is a record of what happened. A
 * call taken in London was taken in London. The audit row carries a sentence
 * saying so, so that somebody reading a split per-office report in six months
 * learns from the record that the split is deliberate.
 *
 * Queue membership is not office-scoped at all: `models/QueueAgentModel.js`
 * carries `queue_uuid`, `status`, `state` and counters and NO `site_uuid` —
 * the office is on the queue (`models/QueueModel.js:56`). So there is no
 * cross-engine write, no saga and no compensating action. What is left is a
 * reporting consequence, and the preview names it.
 *
 * No event is emitted. Nothing downstream holds a stale office: the switch
 * re-reads it per call (`lookup_user` in /opt/fs-xml-api-1.2.5/dialplan_service.py
 * selects `u.site_uuid` directly, and the caches beside it are keyed BY
 * site_uuid), and the identity outbox payload carries no `site_uuid` at all.
 * Writing into a stream that has no consumer, no reconciler and no redrive path
 * would manufacture a silent half-success rather than prevent one.
 *
 * -----------------------------------------------------------------------------
 * SENSITIVE DATA
 *
 * The audit row carries IDENTIFIERS only — the request uuid, the person, the
 * two offices, the actor, and the numbers and handsets that moved. Never the
 * person's `settings` blob, which holds `voicemail_pin`. That is not
 * boilerplate on this platform: tenant-api writes world-readable request logs,
 * so a blob in a record is a PIN in a world-readable log.
 *
 * The decision itself is in `helpers/personOfficeTransfer.js`, which is pure
 * and is proved equal, case by case, to the tested module in
 * `src/lib/person-transfer.ts`
 * (backend-patches/default-api/person-office-transfer/tests/parity.test.cjs).
 */
Object.defineProperty(exports, "__esModule", { value: true });

const crypto_1 = require("crypto");
const User_1 = require("../models/User");
const Site_1 = require("../models/Site");
const DIDNumber_1 = require("../models/DIDNumber");
const database_1 = require("../config/database");
const BaseController_1 = require("./BaseController");
const AdminScopeService_1 = require("../services/AdminScopeService");
const personOfficeTransfer_1 = require("../helpers/personOfficeTransfer");

const model = (mod) => (mod && mod.default) || mod;
const User = model(User_1);
const Site = model(Site_1);
const DIDNumber = model(DIDNumber_1);
const BaseController = model(BaseController_1);
const AdminScopeService = model(AdminScopeService_1);

/* SipDevice is required lazily, next to its one use. UserController already
   requires modules inline in two places, so this is house style rather than a
   new habit, and it keeps the import list to what is always needed. */
const sipDeviceModel = () => model(require("../models/SipDevice"));

const text = (value) => String(value === null || value === undefined ? "" : value).trim();

const fail = (res, message, statusCode) => BaseController.sendErrorStatic(res, message, null, statusCode);

/** The row as the decision wants it, never the Sequelize instance. */
const plainSite = (row) => (row ? { uuid: row.uuid, name: row.name, country: row.country, company_uuid: row.company_uuid } : null);

/**
 * Has a transfer already been carried out under this request uuid?
 *
 * The audit row is committed with the data, so a "yes" here means the work is
 * genuinely done. Keyed on the uuid the client minted and NEVER on the
 * resulting state: a person already sitting in the destination office is
 * state-identical to a completed retry, and only the uuid tells them apart.
 */
async function priorTransfer(companyUuid, transferRequestUuid) {
    const rows = await database_1.sequelize.query(
        `SELECT uuid, changes FROM company_audit_logs
          WHERE company_uuid = ?
            AND action = 'people.office.transfer'
            AND JSON_UNQUOTE(JSON_EXTRACT(changes, '$.transfer_request_uuid')) = ?
          LIMIT 1`,
        { replacements: [companyUuid, transferRequestUuid], type: database_1.sequelize.QueryTypes.SELECT },
    );
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function transferOffice(req, res) {
    const auth = req.auth || {};
    const companyUuid = text(auth.company_uuid);
    const body = req.body || {};
    const targetUuid = text((req.params && req.params.uuid) || body.user_uuid);
    const destinationUuid = text(body.site_uuid);
    const transferRequestUuid = text(body.transfer_request_uuid);
    const dryRun = body.dry_run === true;
    const movingDeviceUuids = Array.isArray(body.move_device_uuids)
        ? body.move_device_uuids.map(text).filter(Boolean)
        : [];

    /* 1. Who is asking. A caller whose scope cannot be worked out is refused
          rather than defaulted to company-wide: fail closed. */
    let callerRole = "";
    let effectiveScope = null;
    try {
        const context = await AdminScopeService.callerContext(auth);
        callerRole = context.callerRole;
        effectiveScope = context.effective_scope;
    }
    catch (error) {
        return fail(res, personOfficeTransfer_1.TRANSFER_DENY_MESSAGES["unresolved-caller"], 403);
    }

    /* 2. The rows, read with the company in the WHERE so nothing from another
          tenant is ever loaded. A row that is not found is handed to the
          decision as "company unknown", which refuses with the same sentence an
          invented uuid gets. `paranoid: false` on the person so that a removed
          person is refused as removed rather than as missing. */
    const personRow = targetUuid
        ? await User.findOne({ where: { uuid: targetUuid, company_uuid: companyUuid }, paranoid: false })
        : null;
    const destinationRow = destinationUuid
        ? await Site.findOne({ where: { uuid: destinationUuid, company_uuid: companyUuid } })
        : null;
    const sourceRow = personRow && text(personRow.site_uuid)
        ? await Site.findOne({ where: { uuid: personRow.site_uuid, company_uuid: companyUuid } })
        : null;

    const person = personRow
        ? {
            uuid: personRow.uuid,
            first_name: personRow.first_name,
            last_name: personRow.last_name,
            email: personRow.email,
            site_uuid: personRow.site_uuid,
            status: personRow.status,
            deleted_at: personRow.deleted_at,
            company_uuid: personRow.company_uuid,
            updated_at: personRow.updated_at,
        }
        : { uuid: targetUuid, company_uuid: null };

    const destination = destinationRow
        ? plainSite(destinationRow)
        : destinationUuid
            ? { uuid: destinationUuid, company_uuid: null }
            : null;

    const numberRows = personRow
        ? await DIDNumber.findAll({
            where: { company_uuid: companyUuid, user_uuid: personRow.uuid, deleted_at: null },
        })
        : [];
    const numbers = numberRows.map((row) => ({
        did_number: row.did_number,
        site_uuid: row.site_uuid,
        country: row.did_country,
    }));

    const SipDevice = sipDeviceModel();
    const deviceRows = personRow
        ? await SipDevice.findAll({
            where: { company_uuid: companyUuid, user_uuid: personRow.uuid, deleted_at: null },
        })
        : [];
    const devices = deviceRows.map((row) => ({ uuid: row.uuid, label: row.label, site_uuid: row.site_uuid }));

    /* 3. May it happen at all? BOTH ends are checked against the caller's
          scope — the half helpers/adminScope.js does not do. */
    const decision = personOfficeTransfer_1.decideOfficeTransfer({
        caller: { uuid: auth.uuid, company_uuid: companyUuid, systemRole: callerRole, scope: effectiveScope },
        person,
        destination,
        source: plainSite(sourceRow),
        numbers,
        expected: { site_uuid: body.expected_site_uuid, updated_at: body.expected_updated_at },
        confirmReleaseNumbers: body.confirm_release_numbers === true,
        /* No entitlement key for multi-office management exists on this
           platform yet. Passing `true` is the honest reading of "there is no
           such gate", not an assumption that every plan includes it; when the
           key exists it is read here and nowhere else. */
        planAllowsTransfer: true,
    });

    const preview = personOfficeTransfer_1.previewTransfer({
        person,
        source: plainSite(sourceRow),
        destination,
        numbers,
        devices,
        memberships: [],
        movingDeviceUuids,
    });

    /* 4. The dry run. It answers with the SAME decision the real call would
          make and the full list of what would change, so an admin can read
          both before agreeing to anything. It is answered after the decision
          so that a preview of a move that would be refused says so. */
    if (dryRun) {
        return BaseController.sendSuccessStatic(res, decision.ok ? "Nothing has been changed. This is what would happen." : decision.message, {
            would_go_ahead: decision.ok,
            reason: decision.reason,
            preview,
        }, 200);
    }

    if (!decision.ok)
        return fail(res, decision.message, decision.status);

    /* 5. Is this a retry of something already done, or a request about
          somebody who is simply already there? */
    let prior = null;
    if (transferRequestUuid) {
        try {
            prior = await priorTransfer(companyUuid, transferRequestUuid);
        }
        catch (error) {
            /* A lookup that cannot run must not be read as "no prior transfer",
               because that answer authorises doing the work twice. */
            return fail(res, "This move could not be checked against moves already made, so it was not made. Try again in a moment.", 503);
        }
    }
    const idempotency = personOfficeTransfer_1.decideTransferIdempotency({
        transferRequestUuid,
        priorSucceeded: Boolean(prior),
        personAtDestination: text(person.site_uuid) === text(destination && destination.uuid),
    });
    if (idempotency.outcome === "no-key")
        return fail(res, idempotency.message, idempotency.status);
    if (idempotency.outcome === "nothing-to-do")
        return fail(res, idempotency.message, idempotency.status);
    if (idempotency.outcome === "already-done") {
        return BaseController.sendSuccessStatic(res, idempotency.message, { already_done: true, audit_uuid: prior.uuid }, 200);
    }

    /* 6. The write. One transaction, and the person's own row LAST: a failure
          part-way then leaves numbers and handsets at the new office with the
          person still at the old one, which reads correctly as "the move did
          not finish" and which repeating completes. The other order leaves a
          person with no number, which reads as "they have been moved". */
    const movedNumbers = numbers.map((entry) => entry.did_number).filter(Boolean);
    const movedDevices = devices.map((d) => text(d.uuid)).filter((uuid) => movingDeviceUuids.indexOf(uuid) !== -1);
    const fromSiteUuid = text(person.site_uuid) || null;
    const auditUuid = (0, crypto_1.randomUUID)();

    const transaction = await database_1.sequelize.transaction();
    let stage = "numbers";
    try {
        if (movedNumbers.length) {
            const [numbersChanged] = await DIDNumber.update({ site_uuid: destination.uuid }, {
                where: { company_uuid: companyUuid, user_uuid: person.uuid, deleted_at: null },
                transaction,
            });
            /* Refuse a partial transfer. If a number cannot move, the whole
               operation fails and nothing moves — a half-moved person is worse
               than an unmoved one. */
            if (numbersChanged !== movedNumbers.length)
                throw new Error("not every number moved");
        }

        stage = "devices";
        if (movedDevices.length) {
            const [devicesChanged] = await SipDevice.update({ site_uuid: destination.uuid }, {
                where: { company_uuid: companyUuid, user_uuid: person.uuid, uuid: movedDevices, deleted_at: null },
                transaction,
            });
            if (devicesChanged !== movedDevices.length)
                throw new Error("not every desk phone moved");
        }

        stage = "person";
        /* Compare-and-swap on the office they were in. A concurrent transfer
           that got there first matches no row, so this changes nothing and the
           whole transaction is rolled back rather than overwriting it. */
        const [personChanged] = await User.update({ site_uuid: destination.uuid }, {
            where: { uuid: person.uuid, company_uuid: companyUuid, site_uuid: fromSiteUuid },
            transaction,
            paranoid: false,
        });
        if (personChanged !== 1)
            throw new Error("the person's office changed while this was running");

        stage = "audit";
        /* Identifiers only. Never the settings blob. */
        const changes = {
            transfer_request_uuid: transferRequestUuid,
            from_site_uuid: fromSiteUuid,
            to_site_uuid: destination.uuid,
            numbers_moved: movedNumbers,
            numbers_released: [],
            devices_moved: movedDevices,
            history_left_at: fromSiteUuid,
            history_note: personOfficeTransfer_1.TRANSFER_HISTORY_NOTE,
            decision_reason: decision.reason,
        };
        await database_1.sequelize.query(
            `INSERT INTO company_audit_logs
               (uuid, company_uuid, actor_uuid, actor_role, acting_for_uuid, action,
                entity_type, entity_uuid, summary, changes, client_ip, created_at)
             VALUES (?, ?, ?, ?, NULL, 'people.office.transfer', 'person', ?, ?, ?, ?, NOW())`,
            {
                replacements: [
                    auditUuid,
                    companyUuid,
                    text(auth.uuid),
                    callerRole,
                    person.uuid,
                    "Moved " + (text(person.first_name) + " " + text(person.last_name)).trim() + " to " + text(destination.name),
                    JSON.stringify(changes),
                    text(req.ip) || null,
                ],
                transaction,
            },
        );

        await transaction.commit();
    }
    catch (error) {
        /* The case that actually leaves data wrong is the one where the UNDO
           fails too. It is never reported as a success, never retryable, and it
           names the person so somebody can go and look. */
        let rollbackFailed = false;
        try {
            await transaction.rollback();
        }
        catch (rollbackError) {
            rollbackFailed = true;
        }
        const who = (text(person.first_name) + " " + text(person.last_name)).trim() || text(person.email) || "that person";
        const report = personOfficeTransfer_1.reportTransferFailure(stage, { rollbackFailed, who });
        return fail(res, report.message, report.status);
    }

    return BaseController.sendSuccessStatic(res, "They have been moved.", {
        audit_uuid: auditUuid,
        transfer_request_uuid: transferRequestUuid,
        from_site_uuid: fromSiteUuid,
        to_site_uuid: destination.uuid,
        numbers_moved: movedNumbers,
        devices_moved: movedDevices,
        history_note: personOfficeTransfer_1.TRANSFER_HISTORY_NOTE,
    }, 200);
}

exports.transferOffice = transferOffice;
exports.default = { transferOffice };
