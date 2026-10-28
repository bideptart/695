"use strict";
/* READ ONLY. Which Stripe mode (test / live) the company payment flows use,
   per licensing company, through dist/helpers/stripeModeStore.paymentFor -
   the same resolution getStripeDetails uses. Prints modes only, never a key.

     node dist/helpers/licensing/stripeModeReport.js        # table + summary
     exit code: 0 = every licensing company resolves to TEST
                3 = at least one is LIVE or unknown (go-stripe-test.sh refuses) */
const path = require("path");

async function report({ sequelize, paymentFor }) {
  const rows = await sequelize.query("SELECT company_uuid FROM licensing_subscriptions ORDER BY company_uuid", { type: sequelize.QueryTypes.SELECT });
  const out = { test: 0, live: 0, unknown: 0, lines: [] };
  for (const r of rows) {
    let mode = "unknown";
    try { const p = await paymentFor(r.company_uuid); mode = p && p.mode ? String(p.mode).toLowerCase() : "unknown"; } catch (e) { mode = "unknown"; }
    if (mode !== "test" && mode !== "live") mode = "unknown";
    out[mode]++;
    out.lines.push(`${r.company_uuid}  ${mode.toUpperCase()}`);
  }
  out.allTest = rows.length > 0 && out.test === rows.length;
  return out;
}
module.exports = { report };

if (require.main === module) {
  require("dotenv").config({ path: path.join(__dirname, "..", "..", "..", ".env") });
  const sequelize = require("../../config/database").sequelize;
  const { paymentFor } = require("../stripeModeStore");
  report({ sequelize, paymentFor }).then((r) => {
    console.log(r.lines.join("\n"));
    console.log(`\nStripe mode of the licensing companies: TEST ${r.test}, LIVE ${r.live}, unknown ${r.unknown}.`);
    return sequelize.close().then(() => process.exit(r.allTest ? 0 : 3));
  }, (e) => { console.error(e && e.message); process.exit(1); });
}
