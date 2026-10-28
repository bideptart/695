"use strict";
/* SAFE_EXPIRY (owner decision 28 Oct 2026; plan-expiry-recommendation-1016.md
   "stop the harm"). Installed as dist/helpers/licensing/safeExpiry.js and read
   by the patched CronController.planInactive / releaseInactiveDID:

   LICENSING_SAFE_EXPIRY=on   (DEFAULT - also when unset) the two jobs no longer
                              switch users off or release numbers, for ANY
                              company. They log what they WOULD have done:
                              "SAFE_EXPIRY would deactivate N users ..." /
                              "SAFE_EXPIRY would release M numbers ...".
                              checkPlanExpiry is untouched: it still marks the
                              company EXPIRED and sends the notice.
   LICENSING_SAFE_EXPIRY=off  the old behaviour, exactly, for every company that
                              is NOT on licensing. A licensing company is never
                              touched by the old jobs (its lifecycle does that,
                              with restore on payment). */

const on = () => String(process.env.LICENSING_SAFE_EXPIRY || "on").trim().toLowerCase() !== "off";

/** uuids of companies on licensing; none before the migration. */
async function licensingCompanies(deps = {}) {
  try {
    const s = deps.sequelize || require("../../config/database").sequelize;
    const rows = await s.query("SELECT company_uuid FROM licensing_subscriptions", { type: s.QueryTypes.SELECT });
    return new Set(rows.map((r) => r.company_uuid));
  } catch (e) {
    const code = (e && e.original && e.original.code) || (e && e.code);
    if (code === "ER_NO_SUCH_TABLE") return new Set();
    throw e;
  }
}

async function wouldDeactivate(User, companies, log = console.log) {
  let users = 0;
  for (const c of companies) users += await User.count({ where: { company_uuid: c.uuid, status: "ACTIVE" } });
  log(`CRON:- planInactive SAFE_EXPIRY would deactivate ${users} users in ${companies.length} companies (no user changed; LICENSING_SAFE_EXPIRY=off restores the old behaviour)`);
  return users;
}

async function wouldRelease(DIDNumber, companies, log = console.log) {
  let numbers = 0;
  for (const c of companies) numbers += await DIDNumber.count({ where: { company_uuid: c.uuid } });
  log(`CRON:- releaseInactiveDID SAFE_EXPIRY would release ${numbers} numbers of ${companies.length} companies (no number released; LICENSING_SAFE_EXPIRY=off restores the old behaviour)`);
  return numbers;
}

module.exports = { on, licensingCompanies, wouldDeactivate, wouldRelease };
