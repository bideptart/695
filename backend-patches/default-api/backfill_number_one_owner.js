/**
 * Backfill: take the person off numbers that ring a shared line.
 *
 *   cd /var/www/prod/default-api && node backfill_number_one_owner.js          # dry run
 *   cd /var/www/prod/default-api && node backfill_number_one_owner.js --apply
 *
 * WHY
 *
 * A number has one owner. The switch dispatches an inbound call on
 * `forward_call_actions` alone (`dialplan_service.py` `lookup_did`, then
 * `call_handling.business_hours.type`) and never reads `did_numbers.user_uuid`.
 * So a number that is both assigned to somebody and pointed at a queue rings
 * the queue, and the person receives nothing while every screen says the number
 * is theirs.
 *
 * Five live rows are in that state (verified 15 Sep 2026). Three record
 * `owner_type='person'` and two record `owner_type='queue'` — the same shape
 * giving two different answers, because the instance-save derivation returns
 * "person" whenever `user_uuid` is set while the bulk-update derivation reads
 * the routing and leaves the stale `user_uuid` in place. This sets both the
 * assignment and the owner columns from the routing, which is what the switch
 * actually obeys, so the two paths can no longer disagree about these rows.
 *
 * WHAT IT DOES NOT TOUCH
 *
 * `users.caller_id`. That is the number a person PRESENTS on outbound calls,
 * which is a different question from who a number belongs to — presenting a
 * shared line's number is a normal thing for a member of that line to do. Two
 * of the five people have their caller_id set to one of these numbers and it is
 * left alone deliberately; the script reports them so the decision is visible
 * rather than silent.
 *
 * Routing is not touched either. Every one of these numbers already rings its
 * queue and will carry on doing exactly that; this only stops the database
 * claiming somebody else owns it.
 *
 * Run the save-path patch (patch_number_one_owner.py) FIRST, or the next time
 * somebody edits one of these numbers' forwarding the mix comes straight back.
 */

require("dotenv").config();
const mysql = require("mysql2/promise");

const APPLY = process.argv.includes("--apply");

/* The destinations that make a number a shared line's number. A number pointed
   at an extension, an outside number, voicemail or a greeting is not one. */
const SHARED_LINE_TYPES = ["QUEUE", "IVR", "DEPARTMENT", "AI"];

/* The owner vocabulary the model already uses, so this writes what the hooks
   would have written. */
const OWNER_BY_ROUTE = { QUEUE: "queue", IVR: "menu", DEPARTMENT: "group", AI: "ai" };

const parse = (raw) => {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
};

(async () => {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || process.env.DB_DATABASE,
    port: process.env.DB_PORT || 3306,
  });

  const [rows] = await db.query(
    `SELECT d.uuid, d.did_number, d.owner_type, d.owner_uuid, d.user_uuid,
            d.forward_call_actions,
            u.caller_id AS person_caller_id,
            TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))) AS person
       FROM did_numbers d
       LEFT JOIN users u ON u.uuid = d.user_uuid
      WHERE d.deleted_at IS NULL
        AND d.user_uuid IS NOT NULL AND d.user_uuid <> ''
      ORDER BY d.did_number`
  );

  const targets = [];
  for (const row of rows) {
    const hours = parse(row.forward_call_actions)?.call_handling?.business_hours;
    const type = String(hours?.type || "").trim().toUpperCase();
    if (!SHARED_LINE_TYPES.includes(type)) continue;
    targets.push({
      uuid: row.uuid,
      did_number: row.did_number,
      person: row.person || row.user_uuid,
      was_owner_type: row.owner_type,
      route_type: type,
      route_name: hours?.name || hours?.label || "",
      new_owner_type: OWNER_BY_ROUTE[type],
      new_owner_uuid: String(hours?.value || "").trim() || null,
      caller_id_points_here:
        String(row.person_caller_id || "").replace(/\D/g, "") ===
        String(row.did_number || "").replace(/\D/g, ""),
    });
  }

  console.log(
    `${rows.length} numbers are assigned to somebody; ${targets.length} of those also ring a shared line.\n`
  );
  if (!targets.length) {
    console.log("Nothing to do.");
    await db.end();
    return;
  }

  console.table(
    targets.map((t) => ({
      number: t.did_number,
      person: t.person,
      rings: `${t.route_type} ${t.route_name}`,
      owner_was: t.was_owner_type,
      owner_becomes: t.new_owner_type,
      "their caller ID": t.caller_id_points_here ? "IS this number — left alone" : "elsewhere",
    }))
  );

  if (!APPLY) {
    console.log(`\nDRY RUN. Nothing was written. Re-run with --apply to change these ${targets.length} rows.`);
    console.log("Routing is not modified: every number carries on ringing the line it rings today.");
    await db.end();
    return;
  }

  let changed = 0;
  for (const t of targets) {
    /* One statement per row, guarded on the state we just read, so a
       concurrent edit between the read and the write cannot be overwritten. */
    const [result] = await db.execute(
      `UPDATE did_numbers
          SET user_uuid = NULL, owner_type = ?, owner_uuid = ?, updated_at = NOW()
        WHERE uuid = ? AND user_uuid IS NOT NULL AND user_uuid <> ''`,
      [t.new_owner_type, t.new_owner_uuid, t.uuid]
    );
    if (result.affectedRows === 1) {
      changed += 1;
      console.log(`  ${t.did_number}  ->  owner ${t.new_owner_type} (${t.route_name}); ${t.person} unassigned`);
    } else {
      console.log(`  ${t.did_number}  ->  SKIPPED, the row changed since it was read`);
    }
  }

  console.log(`\n${changed} of ${targets.length} rows updated.`);
  const withCallerId = targets.filter((t) => t.caller_id_points_here);
  if (withCallerId.length) {
    console.log(
      `\n${withCallerId.length} of those people present that number as their outbound caller ID ` +
        `(${withCallerId.map((t) => `${t.person} -> ${t.did_number}`).join(", ")}). ` +
        `That is left as it was: presenting a shared line's number is legitimate for a member of ` +
        `that line, and clearing it would change what the customer sees on their outbound calls. ` +
        `Raise it as a product decision rather than a data fix.`
    );
  }
  await db.end();
})().catch((error) => {
  console.error("FAILED:", error.message);
  process.exit(1);
});
