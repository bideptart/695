"use strict";
/* Gives each company's Account Owner a seat they already paid for.

     cd /var/www/prod/default-api && node dist/helpers/licensing/backfillOwnerSeats.js           # REPORT ONLY
     cd /var/www/prod/default-api && node dist/helpers/licensing/backfillOwnerSeats.js --apply   # writes

   Why: the licensing backfill added free seats where companies.licenses was
   higher than the licence rows, but some owners (resolved role ADMIN) hold no
   licence row, so the owner shows as having no seat.

   For every company with a licensing subscription whose owner holds no
   non-revoked licence row:
     - a FREE seat (no user, not revoked, unassigned) on the company's MAIN plan
       (licensing_subscriptions.main_plan_uuid) -> given to the owner;
     - only free seats on another plan -> REPORTED, not written (giving the owner
       a different plan changes what they get; the owner decides);
     - no free seat -> REPORTED, not written. Seats are NEVER bought or added here.
   One transaction per company; the chosen row is locked and re-checked. A
   second run finds nothing to do. Read-only unless --apply. */

const path = require("path");
let STORE;
try { STORE = require("./store.sequelize"); } catch (e) { STORE = require("../lib/store.sequelize"); }
const { resolveSystemRole, PEOPLE_SQL } = STORE;

/** The decision for one company (no database). */
function decide({ owner, ownerHasSeat, mainPlan, freeSeats }) {
  if (!owner) return { action: "report", reason: "no owner (no person resolves to ADMIN)" };
  if (ownerHasSeat) return { action: "none", reason: "the owner already holds a seat" };
  const onMain = freeSeats.filter((s) => (s.plan_uuid || mainPlan) === mainPlan);
  if (onMain.length) return { action: "assign", seat: onMain[0].uuid, reason: `free seat on the main plan` };
  if (freeSeats.length) return { action: "report", reason: `${freeSeats.length} free seat(s), none on the main plan - owner decision` };
  return { action: "report", reason: "no free seat - nothing is bought or added" };
}

async function run(s, apply, log = console.log) {
  const T = s.QueryTypes.SELECT;
  const subs = await s.query("SELECT company_uuid, main_plan_uuid FROM licensing_subscriptions ORDER BY company_uuid", { type: T });
  const totals = { assigned: 0, reported: 0, fine: 0 };
  for (const sub of subs) {
    const orgId = sub.company_uuid;
    const people = await s.query(PEOPLE_SQL, { replacements: { orgId }, type: T });
    const ownerRow = people.find((u) => resolveSystemRole(u) === "ADMIN");
    const owner = ownerRow ? ownerRow.uuid : null;
    const seats = await s.query("SELECT uuid, user_uuid, plan_uuid, seat_status, is_license_revoked FROM company_licenses WHERE company_uuid = :orgId ORDER BY id", { replacements: { orgId }, type: T });
    const live = seats.filter((x) => Number(x.is_license_revoked) === 0 && x.seat_status !== "revoked");
    const ownerHasSeat = !!owner && live.some((x) => x.user_uuid === owner);
    const freeSeats = live.filter((x) => !x.user_uuid && (!x.seat_status || x.seat_status === "unassigned"));
    const d = decide({ owner, ownerHasSeat, mainPlan: sub.main_plan_uuid, freeSeats });
    if (d.action === "none") { totals.fine++; continue; }
    if (d.action === "report") { totals.reported++; log(`${orgId}: REPORT - ${d.reason}`); continue; }
    log(`${orgId}: ${apply ? "assign" : "would assign"} free seat ${d.seat} to the owner (${d.reason})`);
    if (!apply) { totals.assigned++; continue; }
    await s.transaction(async (transaction) => {
      const [row] = await s.query("SELECT uuid, user_uuid, is_license_revoked, seat_status FROM company_licenses WHERE uuid = :u AND company_uuid = :orgId FOR UPDATE", { replacements: { u: d.seat, orgId }, type: T, transaction });
      const [again] = await s.query("SELECT COUNT(*) n FROM company_licenses WHERE company_uuid = :orgId AND user_uuid = :owner AND is_license_revoked = 0", { replacements: { orgId, owner }, type: T, transaction });
      if (!row || row.user_uuid || Number(row.is_license_revoked) || Number(again.n) > 0) { log(`${orgId}: changed meanwhile - skipped`); return; }
      await s.query(`UPDATE company_licenses SET user_uuid = :owner, seat_status = 'assigned', assigned_at = NOW(), plan_uuid = COALESCE(plan_uuid, :plan),
                       history = JSON_ARRAY_APPEND(COALESCE(history, JSON_ARRAY()), '$', JSON_OBJECT('at', CURDATE(), 'event', 'Given to the Account Owner by the owner-seat backfill')),
                       updated_at = NOW()
                     WHERE uuid = :u AND company_uuid = :orgId AND user_uuid IS NULL AND is_license_revoked = 0`,
        { replacements: { owner, plan: sub.main_plan_uuid, u: d.seat, orgId }, transaction });
      totals.assigned++;
    });
  }
  log(`\n${apply ? "Written" : "REPORT ONLY - nothing written"}: ${totals.assigned} owner(s) ${apply ? "given" : "would be given"} a seat, ${totals.reported} reported for a decision, ${totals.fine} already fine.${apply ? "" : " Re-run with --apply to write."}`);
  return totals;
}

module.exports = { decide, run };

if (require.main === module) {
  require("dotenv").config({ path: path.join(__dirname, "..", "..", "..", ".env") });
  const s = require("../../config/database").sequelize;
  run(s, process.argv.includes("--apply")).then(() => s.close(), (e) => { console.error(e); process.exit(1); });
}
