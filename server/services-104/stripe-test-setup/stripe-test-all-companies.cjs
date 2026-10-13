// Puts every company of one organisation on the TEST Stripe account.
//
// Each company keeps a saved Stripe customer id (companies.stripe_token) from
// the keys it last paid with. A customer from another account does not exist
// in the test account, so that company's next card or payment fails with
// "No such customer". This clears those ids; the first card then creates a
// fresh test customer.
//
//   node stripe-test-all-companies.cjs <org uuid> --dry-run   report only
//   node stripe-test-all-companies.cjs <org uuid>             do it
//
// Run from /var/www/prod/default-api (its .env and node_modules are used).
// - Refuses unless the stored secret key is a TEST key.
// - Leaves alone any customer that exists in the test account.
// - Writes the undo file (root only) BEFORE changing anything:
//     mysql <db> < /root/stripe-customers.undo-all-<time>.sql
//   puts every cleared id back, for the day you return to live.
// - All rows change in one transaction, or none do.
// - Saved cards are not touched. Prints no key and no customer id.
const path = require("path");
const fs = require("fs");
const root = process.cwd();
require(path.join(root, "node_modules/dotenv")).config({ path: path.join(root, ".env") });
const mysql = require(path.join(root, "node_modules/mysql2/promise"));
const Stripe = require(path.join(root, "node_modules/stripe"));
const CommonHelper = require(path.join(root, "dist/helpers/CommonHelper")).default;

const ORG = process.argv[2];
const DRY = process.argv.includes("--dry-run");
if (!ORG || ORG.startsWith("--")) { console.log("usage: stripe-test-all-companies.cjs <org uuid> [--dry-run]"); process.exit(2); }

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const [[o]] = await db.query("SELECT stripe_secret_key FROM website_settings WHERE uuid = ?", [ORG]);
  if (!o) { console.log("STOPPING: organisation not found. Nothing changed."); process.exit(1); }
  const sk = String(await CommonHelper.decrypt(o.stripe_secret_key)).trim();
  if (!sk.startsWith("sk_test_")) { console.log("STOPPING: the stored secret key is not a test key. Nothing changed."); process.exit(1); }
  const stripe = new Stripe(sk);

  const [[{ total }]] = await db.query("SELECT COUNT(*) AS total FROM companies WHERE website_uuid = ?", [ORG]);
  const [rows] = await db.query("SELECT uuid, stripe_token FROM companies WHERE website_uuid = ? AND stripe_token IS NOT NULL AND stripe_token <> ''", [ORG]);
  const stale = [];
  let kept = 0;
  for (const r of rows) {
    try { const c = await stripe.customers.retrieve(r.stripe_token); if (c.deleted) stale.push(r); else kept += 1; }
    catch (e) { if (e.code === "resource_missing") stale.push(r); else throw e; }
  }
  console.log(`companies: ${total} | with a saved customer: ${rows.length} | already in the test account: ${kept} | to clear: ${stale.length}`);
  if (DRY) { console.log("dry run - nothing changed"); process.exit(0); }
  if (!stale.length) { console.log("nothing to clear - every company is ready for test"); process.exit(0); }

  const undo = `/root/stripe-customers.undo-all-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`;
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  fs.writeFileSync(undo,
    "-- Puts back the saved Stripe customers cleared for test mode. Only fills ids that are still empty.\n" +
    stale.map((r) => `UPDATE companies SET stripe_token = '${esc(r.stripe_token)}' WHERE uuid = '${esc(r.uuid)}' AND (stripe_token IS NULL OR stripe_token = '');`).join("\n") + "\n",
    { mode: 0o600 });

  await db.beginTransaction();
  let cleared = 0;
  for (const r of stale) {
    const [res] = await db.query("UPDATE companies SET stripe_token = NULL WHERE uuid = ? AND stripe_token = ?", [r.uuid, r.stripe_token]);
    cleared += res.affectedRows;
  }
  if (cleared !== stale.length) {
    await db.rollback();
    console.log(`STOPPING: expected ${stale.length} rows, changed ${cleared}. Rolled back - nothing changed.`);
    process.exit(1);
  }
  await db.commit();
  console.log(`cleared: ${cleared} - every company will get a test customer on its first card`);
  console.log(`undo file: ${undo}`);
  console.log(`to return to the live customers later: mysql ${process.env.DB_NAME} < ${undo}`);
  await db.end();
  process.exit(0);
})().catch((e) => { console.error("failed (nothing committed):", e.message); process.exit(1); });
