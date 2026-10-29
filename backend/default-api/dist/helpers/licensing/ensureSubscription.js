"use strict";
/* ensureSubscription(companyUuid): the licensing backfill, for ONE company,
   at the moment Licensing first reads it. Installed as
   dist/helpers/licensing/ensureSubscription.js (patch_dist.py HELPERS).

   Why: backfill.js ran once, at go-live. A company created afterwards by the
   existing sign-up (/api/signup, /api/signup-on-trial - AuthController) gets
   companies.plan_uuid / plan_duration / plan_expiration_date / is_trial /
   licenses and its company_licenses rows, but NO licensing_subscriptions row,
   so Licensing would show it as "no subscription" and refuse quotes.

   What: the SAME decision (backfill.planFor) and the SAME writes
   (backfill.writePlan) the backfill makes, so a company signed up today ends in
   exactly the state the backfill would have left it in:
     subscription  cycle from plan_duration (1 MONTHLY, 12 YEARLY), renewal =
                   plan_expiration_date, state from is_trial / plan_status,
                   main plan = companies.plan_uuid
     licences      rows with no plan get the company plan; seats paid for in
                   companies.licenses but missing as rows are added (unassigned)
     settings      one licensing_settings row with the defaults (INSERT IGNORE)
   Nothing is written unless a subscription is written with it: a company the
   backfill would only REPORT (no plan, a 3- or 6-month duration, no expiry)
   is left exactly as it is, and the reason is returned.

   Idempotent and safe under concurrency: one transaction, the companies row
   locked FOR UPDATE first (the same lock Licensing's withOrgLock takes before a
   subscription exists), then "is there a subscription?" is asked again under
   that lock. A second caller waits, finds the row and writes nothing.

   Called from licensingService.load (GET /api/licensing/snapshot) through the
   store's ensureSubscription(orgId), only when the company has no
   subscription and the caller is not the Super Admin (who is view only). */

function backfill() {
  /* Installed: ./backfill.js beside this file. In the kit: ../scripts/backfill.js. */
  try {
    return require("./backfill");
  } catch (e) {
    if (!e || e.code !== "MODULE_NOT_FOUND" || !String(e.message || "").includes("./backfill")) throw e;
    return require("../scripts/backfill");
  }
}

/** The backfill's decision for one company row (no database). */
const decide = (company, hasSubscription) => backfill().planFor(company, hasSubscription);

/** True when the decision creates a subscription (the only case anything is written). */
const writesSubscription = (plan) => plan.writes.some((w) => w.what === "subscription");

const SEAT_EVENT = "Added when Licensing first opened (seats paid at sign-up)";

async function ensureSubscription(companyUuid, opts = {}) {
  if (!companyUuid) return { created: false, report: ["no company"] };
  const s = opts.sequelize || require("../../config/database").sequelize;
  const B = backfill();
  const T = s.QueryTypes.SELECT;
  return s.transaction(async (transaction) => {
    const locked = await s.query("SELECT uuid FROM companies WHERE uuid = :c AND deleted_at IS NULL FOR UPDATE", { replacements: { c: companyUuid }, type: T, transaction });
    if (!locked.length) return { created: false, report: ["no such company"] };
    const sub = await s.query("SELECT company_uuid FROM licensing_subscriptions WHERE company_uuid = :c", { replacements: { c: companyUuid }, type: T, transaction });
    if (sub.length) return { created: false, report: [] };
    const [company] = await s.query(`${B.COMPANY_SQL} WHERE c.uuid = :c AND c.deleted_at IS NULL`, { replacements: { c: companyUuid }, type: T, transaction });
    if (!company) return { created: false, report: ["no such company"] };
    const plan = B.planFor(company, false);
    if (!writesSubscription(plan)) return { created: false, report: plan.report };
    await B.writePlan(s, companyUuid, plan, transaction, SEAT_EVENT);
    return { created: true, report: plan.report, writes: plan.writes };
  });
}

module.exports = { ensureSubscription, decide, writesSubscription, SEAT_EVENT };
