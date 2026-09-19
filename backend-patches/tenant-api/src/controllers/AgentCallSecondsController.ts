/* Queue and direct talk time, per call, for the agent-day report.
 *
 * WHY THIS ENDPOINT EXISTS AT ALL
 *
 * campaign-api builds every agent's occupancy from an array of calls. Until
 * CC-1 that array came from one place, `campaign_call_logs`, which holds
 * campaign calls and nothing else — so somebody who spent the whole day on
 * inbound queue calls had an empty array and read near-zero occupancy.
 *
 * The rest of their talk time is in this tenant's MySQL `call_history`, in the
 * same shape: one `billsec` per call. campaign-api cannot read it — it is a
 * mongoose-only service with no MySQL client in its bundle — and giving it one
 * would mean putting database credentials into a second service. tenant-api
 * already holds those connections and already exposes one internal endpoint to
 * campaign-api over localhost behind a shared secret
 * (`internal/live-call-today-summary`, used in production today). This is the
 * second endpoint on that same channel.
 *
 * It is READ ONLY: one SELECT, no writes, no schema change.
 *
 * FOUR THINGS IT HAS TO GET RIGHT
 *
 * 1. One row per real call. `/opt/cdr-ingest.py` inserts a leg on its own when
 *    its partner has not arrived yet, pointing `b_leg_uuid` at the expected
 *    partner, and merges the pair later. Pairs that never merged are still two
 *    rows, both carrying billsec, and a plain SUM would count that call twice.
 *    The rows are collapsed on the same identity the ingest itself uses — the
 *    lexicographically smaller of the two uuids — keeping the row with the
 *    larger billsec, which is the ingest's own merge rule.
 *
 * 2. Only calls that reached somebody. A queue answers immediately to start the
 *    hold music, and an agent's ring leg can carry early media, so billsec on a
 *    leg that never bridged is hold music or ring-back, not talk. The bridge
 *    test is the same one `CallListRepository.reportAgents` already uses, so
 *    the two readers agree about what a call is.
 *
 * 3. billsec is not talk time on a queue call. The queue answers the caller
 *    straight away to start the hold music, so billsec on the caller's leg
 *    runs from the hold music. `waitsec` is the gap, and cdr-ingest's own
 *    comment says "talk time is billsec - waitsec". Since 1 Sep, 16,387
 *    seconds of queue billsec contain 2,837 seconds of hold.
 *
 * 4. Only this company's people. `extension` does not always hold one of ours —
 *    on an answered queue call the CDR merge has historically written the
 *    caller's number there. Restricting the query to the extensions the caller
 *    names means such a row is attributed to nobody, which is what happens
 *    today, rather than to an invented agent.
 *
 * WHAT THE CALLER DOES WITH `ids`
 *
 * A campaign call is in BOTH stores. Every id this call is known by is returned
 * so campaign-api can drop a row it has already counted from the campaign log.
 * `forward_type` is not a safe discriminator for that — measured across every
 * tenant for 15–19 Sep, campaign calls appear in call_history as CAMPAIGN, as
 * NULL, as QUEUE and as EXTENSION.
 *
 * This file is the TypeScript twin of the compiled controller shipped by
 * backend-patches/tenant-api/patch_agent_call_seconds.py. The two must move
 * together.
 */

import { Request, Response } from "express";
import { QueryTypes } from "sequelize";

import getSequelizeInstance from "@/config/database";
import { ResponseModel } from "@/controllers/ResponseModel";

/* Bounds. A report asking for more than this is a bug or an attack, not a
   supervisor: the real platform-wide volume is roughly 15,000 rows per 19
   days, so none of these bind in normal use. */
const MAX_DAYS = 100;
const MAX_EXTENSIONS = 1000;
const MAX_ROWS = 50000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface AgentCallSecondsRow {
  extension: string;
  /* Epoch milliseconds of the call's start. */
  started: number;
  /* Talk seconds: billsec minus the wait that billsec contains. */
  seconds: number;
  answered: boolean;
  /* forward_type as stored: QUEUE, CAMPAIGN, EXTENSION, DEPARTMENT, "" ... */
  kind: string;
  /* Every id this call is known by, lower-cased. */
  ids: string[];
}

/* An ISO date-time or epoch milliseconds -> "YYYY-MM-DD HH:MM:SS" in UTC.
   `call_history.start_stamp` is stored in UTC by /opt/cdr-ingest.py, and the
   existing reportAgents reader converts its own range to UTC before comparing,
   so UTC is the contract on this column. */
const utcSql = (value: unknown): string | null => {
  const ms = typeof value === "number" ? value : Date.parse(String(value ?? ""));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
};

const cleanExtension = (value: unknown): string => String(value ?? "").trim();

export const agentCallSeconds = async (req: Request, res: Response) => {
  try {
    const body: any = req.body || {};
    const tenantDbName = String(body.tenantDbName || "").trim();
    /* Interpolated into a schema-qualified table name, so it is whitelisted
       rather than escaped. */
    if (!tenantDbName || !/^[A-Za-z0-9_]{1,64}$/.test(tenantDbName)) {
      return res.status(400).json({ message: "tenantDbName is required" });
    }

    const fromSql = utcSql(body.from);
    const toSql = utcSql(body.to);
    if (!fromSql || !toSql) {
      return res.status(400).json({ message: "from and to are required (ISO date-time or epoch ms)" });
    }
    const fromMs = Date.parse(`${fromSql}Z`);
    const toMs = Date.parse(`${toSql}Z`);
    if (!(toMs > fromMs)) {
      return res.status(400).json({ message: "to must be after from" });
    }
    if (toMs - fromMs > MAX_DAYS * DAY_MS) {
      return res.status(400).json({ message: `range is longer than ${MAX_DAYS} days` });
    }

    const extensions = Array.from(
      new Set(
        (Array.isArray(body.extensions) ? body.extensions : [])
          .map(cleanExtension)
          .filter((e: string) => e && /^[A-Za-z0-9_.\-]{1,16}$/.test(e)),
      ),
    );
    if (!extensions.length) {
      /* Nobody to attribute anything to. An empty answer, not an error: the
         caller asked honestly and there is nothing to say. */
      return res.status(200).send(
        new ResponseModel({
          success: true,
          data: { message: "Success", result: { rows: [], truncated: false, scanned: 0 } },
        }),
      );
    }
    if (extensions.length > MAX_EXTENSIONS) {
      return res.status(400).json({ message: `at most ${MAX_EXTENSIONS} extensions at a time` });
    }

    const sequelize = getSequelizeInstance(tenantDbName);

    const sql =
      "SELECT extension, started, seconds, answered, kind, uuid, bleg, sipcall_id" +
      " FROM (" +
      "   SELECT TRIM(IFNULL(ch.extension, '')) AS extension," +
      /* The clock starts when the PERSON came on the line. billsec runs from
         the switch answering, and for a queue that is the hold music; waitsec
         is the gap, stored separately by /opt/cdr-ingest.py for exactly this
         reason ("talk time is billsec - waitsec", its own comment). Measured
         on 181 since 1 Sep: 16,387 queue billsec contains 2,837 seconds of
         hold, so billsec alone would overstate queue talk by 17%. */
      "          (TIMESTAMPDIFF(SECOND, '1970-01-01 00:00:00', ch.start_stamp)" +
      "            + GREATEST(IFNULL(ch.waitsec, 0), 0)) * 1000 AS started," +
      "          GREATEST(IFNULL(ch.billsec, 0) - GREATEST(IFNULL(ch.waitsec, 0), 0), 0) AS seconds," +
      "          CASE WHEN ch.bridge_uuid IS NOT NULL AND ch.bridge_uuid <> '' THEN 1 ELSE 0 END AS answered," +
      "          IFNULL(ch.forward_type, '') AS kind," +
      "          LOWER(IFNULL(ch.xml_cdr_uuid, '')) AS uuid," +
      "          LOWER(IFNULL(ch.b_leg_uuid, '')) AS bleg," +
      "          LOWER(IFNULL(ch.sipcall_id, '')) AS sipcall_id," +
      "          ROW_NUMBER() OVER (" +
      "            PARTITION BY CASE" +
      "              WHEN ch.b_leg_uuid IS NOT NULL AND ch.b_leg_uuid <> ''" +
      "                   AND LOWER(ch.b_leg_uuid) < LOWER(ch.xml_cdr_uuid)" +
      "              THEN LOWER(ch.b_leg_uuid) ELSE LOWER(ch.xml_cdr_uuid) END" +
      "            ORDER BY ch.billsec DESC, ch.id ASC) AS rn" +
      `   FROM \`${tenantDbName}\`.\`call_history\` ch` +
      "   WHERE ch.is_deleted = 'N'" +
      "     AND IFNULL(ch.direction, '') <> 'local'" +
      "     AND ch.start_stamp >= :fromSql AND ch.start_stamp < :toSql" +
      "     AND IFNULL(ch.billsec, 0) - GREATEST(IFNULL(ch.waitsec, 0), 0) > 0" +
      "     AND ch.bridge_uuid IS NOT NULL AND ch.bridge_uuid <> ''" +
      "     AND TRIM(IFNULL(ch.extension, '')) IN (:extensions)" +
      " ) merged WHERE rn = 1" +
      " ORDER BY started ASC" +
      ` LIMIT ${MAX_ROWS + 1}`;

    const raw: any[] = await sequelize.query(sql, {
      type: QueryTypes.SELECT,
      replacements: { fromSql, toSql, extensions },
    });

    const truncated = raw.length > MAX_ROWS;
    const rows: AgentCallSecondsRow[] = (truncated ? raw.slice(0, MAX_ROWS) : raw).map((r: any) => ({
      extension: String(r.extension || ""),
      started: Number(r.started) || 0,
      seconds: Math.max(0, Number(r.seconds) || 0),
      answered: Number(r.answered) === 1,
      kind: String(r.kind || ""),
      ids: [String(r.uuid || ""), String(r.bleg || ""), String(r.sipcall_id || "")].filter(Boolean),
    }));

    return res.status(200).send(
      new ResponseModel({
        success: true,
        data: { message: "Success", result: { rows, truncated, scanned: raw.length } },
      }),
    );
  } catch (error: any) {
    console.error("[agent-call-seconds] failed:", error?.message || error);
    return res.status(error?.status || 500).json({
      message: error?.message || "Failed to read agent call seconds",
    });
  }
};
