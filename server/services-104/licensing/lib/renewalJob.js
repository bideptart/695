"use strict";
/* The licensing renewal job. Installed as dist/helpers/licensing/renewalJob.js.

   For every organization with a licensing subscription whose renewal date (or
   trial end) is today or earlier, in this order (licensingService.renewOrg):
     1. cancelled at renewal -> the subscription ends, nothing is billed;
     2. scheduled plan changes due on or before the renewal are applied;
     3. a pending billing-cycle switch is applied;
     4. the bill (seats at their plan price + add-ons + tax) is paid by the
        org's settings.pay.renewal (card | credits | credits_then_card, with
        auto top-up);
     5. paid -> renewal date moves one cycle, state active;
        not paid -> invoice 'failed', account state 'hold', retried on the next
        run with a new attempt key (the previous key is never charged again).

   NOT SCHEDULED BY DEFAULT. Automatic plan renewal on this server was switched
   off on the owner's instruction on 6 Oct 2026 (app.js: "AUTOPAYMENT DISABLED
   ... do not re-enable without asking"). app.js only schedules this when
   LICENSING_RENEWAL_CRON=on is set in default-api's .env, which needs the
   owner's yes. It can always be run by hand:

     node dist/helpers/licensing/renewalJob.js --as-of 2026-11-14   # runs it
*/

async function runLicensingRenewals(asOf) {
  const { service } = require("./licensingRoutes");
  const today = asOf || new Date().toISOString().slice(0, 10);
  const results = await service().runRenewals(today);
  for (const r of results) console.log(`[licensing renewal ${today}] ${r.orgId}: ${r.message}`);
  return results;
}

const cronEnabled = () => String(process.env.LICENSING_RENEWAL_CRON || "").trim().toLowerCase() === "on";

/* The plan-expiry lifecycle (lib/lifecycle.js): moves licensing companies
   between states, sends notices, logs every move. Scheduled at 00:20 UTC only
   with LICENSING_LIFECYCLE_CRON=on. Number release at day 90 additionally
   needs LICENSING_RELEASE_NUMBERS=on. */
async function runLicensingLifecycle(asOf) {
  const { service } = require("./licensingRoutes");
  const today = asOf || new Date().toISOString().slice(0, 10);
  const results = await service().runLifecycle(today);
  for (const r of results) console.log(`[licensing lifecycle ${today}] ${r.orgId}: ${r.from} -> ${r.to}${r.reason ? ` (${r.reason})` : ""}${r.blockers && r.blockers.length ? ` blocked: ${r.blockers.join("; ")}` : ""}${r.notices && r.notices.length ? ` notices: ${r.notices.join(",")}` : ""}`);
  return results;
}
const lifecycleCronEnabled = () => String(process.env.LICENSING_LIFECYCLE_CRON || "").trim().toLowerCase() === "on";

module.exports = { runLicensingRenewals, cronEnabled, runLicensingLifecycle, lifecycleCronEnabled };

if (require.main === module) {
  require("dotenv").config({ path: require("path").join(__dirname, "..", "..", "..", ".env") });
  const i = process.argv.indexOf("--as-of");
  const asOf = i > 0 ? process.argv[i + 1] : undefined;
  const lifecycle = process.argv.includes("--lifecycle");
  (lifecycle ? runLicensingLifecycle(asOf) : runLicensingRenewals(asOf)).then((r) => { console.log(`${r.length} organization(s) ${lifecycle ? "moved or notified" : "renewed or held"}.`); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
}
