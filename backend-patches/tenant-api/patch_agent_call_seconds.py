#!/usr/bin/env python3
"""CC-1 (part 1 of 3) - give campaign-api a way to read queue and direct talk time.

WHY THIS EXISTS

`agent-day/summary` builds every agent's occupancy from a `CallRow[]`. In the
live campaign-api bundle on 181 that array is assembled in
`./src/repositories/AgentDayRepository.ts`, and it has exactly one source:

    const CallLog = tenantDB.models.campaign_call_logs;

campaign_call_logs holds CAMPAIGN calls and nothing else, so an agent who spent
the day on inbound queue calls has an empty array and reads near-zero occupancy.

Queue and direct talk time DOES exist, and in a structurally identical shape - a
`billsec` per call - but in a different engine: the per-tenant MySQL table
`call_history`, written by `/opt/cdr-ingest.py` from the FreeSWITCH CDR files.
campaign-api is mongoose-only; its bundle contains zero references to mysql2 or
sequelize (measured on 181: `grep -c "mysql2\\|sequelize\\|knex"` = 0, control:
`mongoose` is found in the same file). tenant-api already owns those MySQL
connections and already exposes one internal endpoint to campaign-api over
localhost with a shared secret:

    tenant-api  routers/api.js:208
        POST /api/v1/internal/live-call-today-summary  [PrivateCallAuth]
    campaign-api  src/repositories/LiveCallRepository.ts:493
        DirectTenantApiService.callTenantApi("internal/live-call-today-summary", ...)

That channel is in production today. This patch adds a second endpoint on it
rather than putting MySQL credentials into campaign-api's .env.

WHAT IT ADDS

    POST /api/v1/internal/agent-call-seconds        [PrivateCallAuth]
    body: { tenantDbName, from, to, extensions: [] }
    -> { rows: [ { extension, started, seconds, answered, kind, ids[] } ],
         truncated, scanned }

One row per REAL call (see the merge key below), for the company's own
extensions only. `started` is epoch milliseconds of the moment the PERSON came
on the line and `seconds` is their talk time, so the row drops straight into the
existing `CallRow` shape the pure `agentDay` module already takes. No change to
the pure arithmetic is needed or made.

FOUR THINGS THE READER HAS TO GET RIGHT, ALL MEASURED ON 181

1. UNMERGED LEG PAIRS WOULD DOUBLE-COUNT.
   cdr-ingest inserts a leg solo when its partner has not arrived, pointing
   `b_leg_uuid` at the expected partner, and merges later. 111 pairs since
   1 Sep still sit as two rows with billsec > 0 on both. Counting both doubles
   that call. So rows are collapsed on a merge key - the lexicographically
   smaller of (xml_cdr_uuid, b_leg_uuid) when a partner is named - and one row
   per key survives, the one with the larger billsec, which is the same rule
   cdr-ingest's own merge uses (`billsec = max(carrier, user)`).

2. CAMPAIGN CALLS ARE IN BOTH PLACES AND MUST NOT BE COUNTED TWICE.
   Measured across every tenant for 15-19 Sep: 1,000 campaign_call_logs rows,
   974 of which have a matching call_history row. Their forward_type is NOT a
   safe discriminator - 698 CAMPAIGN, but also 240 NULL, 32 QUEUE and 4
   EXTENSION. So this endpoint returns each row's call ids and campaign-api
   drops the ones it has already counted from campaign_call_logs. The ids are
   returned rather than filtered here because only campaign-api knows which
   campaign rows it loaded.

3. BILLSEC IS NOT TALK TIME ON A QUEUE CALL.
   The queue answers the caller straight away to start the hold music, so
   billsec on the caller's leg runs from the hold music, not from the agent.
   /opt/cdr-ingest.py stores the gap separately as `waitsec` and its own
   comment says "talk time is billsec - waitsec". Measured across every tenant
   since 1 Sep: 16,387 seconds of queue billsec contain 2,837 seconds of hold -
   counting billsec would overstate queue talk by 17%, and on short calls by
   far more (one real call: billsec 17, waitsec 14, talk 3). Confirmed
   leg-against-leg: the carrier leg of call d524e47e read billsec 374 /
   waitsec 8, and the agent's own leg efb9fd15 read billsec 366.

4. `extension` IS NOT ALWAYS ONE OF OUR PEOPLE.
   On an answered inbound QUEUE call the merge writes the CALLER's number into
   `extension` (see patch_queue_agent_extension.py, part 3). Restricting the
   query to the caller-supplied extension list means such a row is attributed
   to nobody - exactly today's behaviour - instead of inventing an agent. This
   patch is therefore safe to deploy before or after part 3; part 3 is what
   makes those rows attributable.

SAFETY

  * Read-only. One SELECT. No write of any kind.
  * New file + one anchored route line. Nothing existing is rewritten.
  * Behind PrivateCallAuth, the same gate as the endpoint next to it.
  * Bounded: at most 100 days, 1000 extensions, 50000 rows per call.

USAGE

    python3 patch_agent_call_seconds.py [--check] <path to tenant-api/dist>

Idempotent: the marker is checked first, the anchor is asserted to appear
exactly once, and a second run prints ALREADY APPLIED with an unchanged md5.
Backs up in the same operation that rewrites.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_AGENT_CALL_SECONDS_V1"

CONTROLLER_NAME = "AgentCallSecondsController.js"

# The route line already in the file that this one is inserted after. Asserted
# to appear exactly once; if tenant-api's router has been reshaped, abort.
ANCHOR_ROUTE = (
    '        this.router.post(`${this.path}/internal/live-call-today-summary`, '
    "PrivateCallAuth_1.PrivateCallAuth, this.call_history.liveCallTodaySummary);\n"
)

NEW_ROUTE = (
    "        /*" + MARKER + "*/\n"
    "        /* CC-1: queue and direct talk time for the agent-day report.\n"
    "           Internal only - campaign-api over localhost with the shared\n"
    "           secret, the same gate as the line above. Read-only. */\n"
    "        this.router.post(`${this.path}/internal/agent-call-seconds`, "
    "PrivateCallAuth_1.PrivateCallAuth, AgentCallSeconds_1.agentCallSeconds);\n"
)

ANCHOR_IMPORT = 'const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");\n'

NEW_IMPORT = (
    "const AgentCallSeconds_1 = require(\"../controllers/" + CONTROLLER_NAME[:-3] + "\");\n"
)

CONTROLLER_SOURCE = r'''"use strict";
/* ''' + MARKER + r'''
 *
 * CC-1 part 1: one call per row of queue / direct / campaign talk time for the
 * company's own extensions, read from this tenant's MySQL `call_history`.
 *
 * Shipped as a dist patch (backend-patches/tenant-api/patch_agent_call_seconds.py).
 * The TypeScript twin is backend-patches/tenant-api/src/controllers/AgentCallSecondsController.ts.
 *
 * Read-only: one SELECT, no writes, no schema change.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.agentCallSeconds = void 0;
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const ResponseModel_1 = require("./ResponseModel");
/* Bounds. A report asking for more than this is a bug or an attack, not a
   supervisor. The real platform-wide volume is ~15k rows per 19 days, so
   these are far from binding in normal use. */
const MAX_DAYS = 100;
const MAX_EXTENSIONS = 1000;
const MAX_ROWS = 50000;
const DAY_MS = 24 * 60 * 60 * 1000;
/* "2026-09-18T07:00:00.000Z" or epoch ms -> "2026-09-18 07:00:00" (UTC).
   call_history.start_stamp is stored in UTC by /opt/cdr-ingest.py, and the
   existing reportAgents reader converts its own range to UTC before comparing,
   so UTC is the contract on this column. */
const utcSql = (value) => {
    const ms = typeof value === "number" ? value : Date.parse(String(value !== null && value !== void 0 ? value : ""));
    if (!Number.isFinite(ms))
        return null;
    return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
};
const cleanExtension = (value) => String(value !== null && value !== void 0 ? value : "").trim();
const agentCallSeconds = async (req, res) => {
    var _a;
    try {
        const body = req.body || {};
        const tenantDbName = String(body.tenantDbName || "").trim();
        /* The db name is a MySQL identifier that this service interpolates into
           a schema-qualified name, so it is whitelisted, not escaped. */
        if (!tenantDbName || !/^[A-Za-z0-9_]{1,64}$/.test(tenantDbName)) {
            return res.status(400).json({ message: "tenantDbName is required" });
        }
        const fromSql = utcSql(body.from);
        const toSql = utcSql(body.to);
        if (!fromSql || !toSql) {
            return res.status(400).json({ message: "from and to are required (ISO date-time or epoch ms)" });
        }
        const fromMs = Date.parse(fromSql + "Z");
        const toMs = Date.parse(toSql + "Z");
        if (!(toMs > fromMs)) {
            return res.status(400).json({ message: "to must be after from" });
        }
        if (toMs - fromMs > MAX_DAYS * DAY_MS) {
            return res.status(400).json({ message: "range is longer than " + MAX_DAYS + " days" });
        }
        const extensions = Array.from(new Set((Array.isArray(body.extensions) ? body.extensions : [])
            .map(cleanExtension)
            .filter((e) => e && /^[A-Za-z0-9_.\-]{1,16}$/.test(e))));
        if (!extensions.length) {
            /* Nobody to attribute anything to. An empty answer, not an error:
               the caller asked honestly and there is nothing to say. */
            return res.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: { message: "Success", result: { rows: [], truncated: false, scanned: 0 } },
            }));
        }
        if (extensions.length > MAX_EXTENSIONS) {
            return res.status(400).json({ message: "at most " + MAX_EXTENSIONS + " extensions at a time" });
        }
        const sequelize = (0, database_1.default)(tenantDbName);
        /* One row per REAL call.
         *
         * cdr-ingest writes a leg solo when its partner has not arrived yet,
         * with b_leg_uuid naming the expected partner, and merges when it does.
         * 111 pairs since 1 Sep are still two rows with billsec on both, so a
         * naive SUM(billsec) counts those calls twice. The merge key below is
         * the same identity cdr-ingest uses, and the surviving row is the one
         * with the larger billsec - again its own rule (billsec = max of the
         * two legs).
         *
         * `direction <> 'local'`, `is_deleted = 'N'` and "answered means a
         * bridge_uuid" all match the existing reportAgents reader in
         * repositories/CallListRepository.js, so the two readers agree about
         * what a call is and what counts as talk. The bridge test matters:
         * a queue answers immediately to start the hold music, and an agent's
         * ring leg can carry early media, so billsec on an UNBRIDGED leg is
         * hold music or ring-back, not talk. Measured on 181 for one tenant
         * on 18 Sep: 36 such legs carrying 972s, of which 15 (350s) are
         * unanswered queue offers. Counting those would inflate occupancy,
         * which is the opposite of the defect being fixed.
         */
        const sql = "SELECT extension, started, seconds, answered, kind, uuid, bleg, sipcall_id"
            + " FROM ("
            + "   SELECT TRIM(IFNULL(ch.extension, '')) AS extension,"
            /* The clock starts when the PERSON came on the line, not when the
               call arrived: billsec runs from the switch answering, and for a
               queue that is the hold music. waitsec is the gap, stored
               separately by /opt/cdr-ingest.py for exactly this reason - its
               own comment says "talk time is billsec - waitsec". Measured on
               181 since 1 Sep: 16,387 queue billsec contains 2,837 seconds of
               hold, so counting billsec would overstate queue talk by 17%.
               Confirmed leg-against-leg on one real call: the carrier leg read
               billsec 374 / waitsec 8 and the agent's own leg read 366. */
            + "          (TIMESTAMPDIFF(SECOND, '1970-01-01 00:00:00', ch.start_stamp)"
            + "            + GREATEST(IFNULL(ch.waitsec, 0), 0)) * 1000 AS started,"
            + "          GREATEST(IFNULL(ch.billsec, 0) - GREATEST(IFNULL(ch.waitsec, 0), 0), 0) AS seconds,"
            + "          CASE WHEN ch.bridge_uuid IS NOT NULL AND ch.bridge_uuid <> '' THEN 1 ELSE 0 END AS answered,"
            + "          IFNULL(ch.forward_type, '') AS kind,"
            + "          LOWER(IFNULL(ch.xml_cdr_uuid, '')) AS uuid,"
            + "          LOWER(IFNULL(ch.b_leg_uuid, '')) AS bleg,"
            + "          LOWER(IFNULL(ch.sipcall_id, '')) AS sipcall_id,"
            + "          ROW_NUMBER() OVER ("
            + "            PARTITION BY CASE"
            + "              WHEN ch.b_leg_uuid IS NOT NULL AND ch.b_leg_uuid <> ''"
            + "                   AND LOWER(ch.b_leg_uuid) < LOWER(ch.xml_cdr_uuid)"
            + "              THEN LOWER(ch.b_leg_uuid) ELSE LOWER(ch.xml_cdr_uuid) END"
            + "            ORDER BY ch.billsec DESC, ch.id ASC) AS rn"
            + "   FROM `" + tenantDbName + "`.`call_history` ch"
            + "   WHERE ch.is_deleted = 'N'"
            + "     AND IFNULL(ch.direction, '') <> 'local'"
            + "     AND ch.start_stamp >= :fromSql AND ch.start_stamp < :toSql"
            + "     AND IFNULL(ch.billsec, 0) - GREATEST(IFNULL(ch.waitsec, 0), 0) > 0"
            + "     AND ch.bridge_uuid IS NOT NULL AND ch.bridge_uuid <> ''"
            + "     AND TRIM(IFNULL(ch.extension, '')) IN (:extensions)"
            + " ) merged WHERE rn = 1"
            + " ORDER BY started ASC"
            + " LIMIT " + (MAX_ROWS + 1);
        const raw = await sequelize.query(sql, {
            type: sequelize_1.QueryTypes.SELECT,
            replacements: { fromSql, toSql, extensions },
        });
        const truncated = raw.length > MAX_ROWS;
        const rows = (truncated ? raw.slice(0, MAX_ROWS) : raw).map((r) => ({
            extension: String(r.extension || ""),
            started: Number(r.started) || 0,
            seconds: Math.max(0, Number(r.seconds) || 0),
            answered: Number(r.answered) === 1,
            kind: String(r.kind || ""),
            /* Every id this call is known by, so the caller can recognise a
               call it has already counted from the campaign call log. */
            ids: [String(r.uuid || ""), String(r.bleg || ""), String(r.sipcall_id || "")].filter(Boolean),
        }));
        return res.status(200).send(new ResponseModel_1.ResponseModel({
            success: true,
            data: { message: "Success", result: { rows, truncated, scanned: raw.length } },
        }));
    }
    catch (error) {
        console.error("[agent-call-seconds] failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return res.status(((_a = error) === null || _a === void 0 ? void 0 : _a.status) || 500).json({
            message: (error === null || error === void 0 ? void 0 : error.message) || "Failed to read agent call seconds",
        });
    }
};
exports.agentCallSeconds = agentCallSeconds;
'''

REQUIRED_SYMBOLS = {
    "exports.ApiRoute": "the tenant-api router being extended",
    "PrivateCallAuth_1.PrivateCallAuth": "the internal-secret gate this route reuses",
}


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    if not args:
        raise SystemExit("usage: patch_agent_call_seconds.py [--check] <tenant-api/dist>")

    dist = pathlib.Path(args[0])
    if not dist.is_dir():
        raise SystemExit("ABORT: not a directory: %s" % dist)

    router = dist / "routers" / "api.js"
    controller = dist / "controllers" / CONTROLLER_NAME
    db_config = dist / "config" / "database.js"
    response_model = dist / "controllers" / "ResponseModel.js"

    for needed in (router, db_config, response_model):
        if not needed.is_file():
            raise SystemExit("ABORT: expected file missing: %s" % needed)

    source = router.read_text()
    print("router: %s" % router)
    print("md5:    %s" % md5(router))

    if MARKER in source and controller.is_file():
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(router))
        return 0
    if MARKER in source or controller.is_file():
        raise SystemExit(
            "ABORT: half-applied - marker in router: %s, controller present: %s. "
            "Roll back before re-running." % (MARKER in source, controller.is_file())
        )

    for symbol, why in REQUIRED_SYMBOLS.items():
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    # The two things this patch depends on, asserted rather than assumed.
    if "exports.default = getSequelizeInstance" not in db_config.read_text():
        raise SystemExit("ABORT: config/database.js no longer default-exports getSequelizeInstance")
    if "exports.ResponseModel" not in response_model.read_text():
        raise SystemExit("ABORT: controllers/ResponseModel.js no longer exports ResponseModel")

    n_route = source.count(ANCHOR_ROUTE)
    if n_route != 1:
        raise SystemExit(
            "ABORT: expected the live-call-today-summary route exactly once, found %d - "
            "the compiled router has drifted; re-read it before patching" % n_route
        )
    n_import = source.count(ANCHOR_IMPORT)
    if n_import != 1:
        raise SystemExit(
            "ABORT: expected the PrivateCallAuth require exactly once, found %d" % n_import
        )

    routes_before = source.count("this.router.post(")

    patched = source.replace(ANCHOR_IMPORT, ANCHOR_IMPORT + NEW_IMPORT, 1)
    patched = patched.replace(ANCHOR_ROUTE, ANCHOR_ROUTE + NEW_ROUTE, 1)

    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")
    if patched.count("this.router.post(") != routes_before + 1:
        raise SystemExit("ABORT: expected exactly one new route, the count moved by something else")
    if patched.index("const AgentCallSeconds_1") > patched.index("AgentCallSeconds_1.agentCallSeconds"):
        raise SystemExit("ABORT: the new controller would be used before it is required")
    if patched.count(MARKER) != 1:
        raise SystemExit("ABORT: the marker must appear exactly once in the router")

    if check_only:
        print("CHECK ONLY: anchors found, the patch fits.")
        print("  would create: %s" % controller)
        print("  would add:    1 route, 1 require to %s" % router)
        print("Nothing written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = router.with_name(router.name + ".bak-agentcallseconds-" + stamp)
    shutil.copy2(str(router), str(backup))
    controller.write_text(CONTROLLER_SOURCE)
    router.write_text(patched)
    print("backup:  %s" % backup)
    print("created: %s" % controller)
    print("PATCHED. new router md5: %s" % md5(router))
    print("Next: node --check both files, then reload (deploy step, owner approval).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
