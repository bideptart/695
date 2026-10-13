// Read-only checks for the 695 test Stripe setup. Prints no key values.
//   node stripe-test-setup.cjs <org uuid> <company uuid>
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const root = process.cwd();
require(path.join(root, "node_modules/dotenv")).config({ path: path.join(root, ".env") });
const mysql = require(path.join(root, "node_modules/mysql2/promise"));
const Stripe = require(path.join(root, "node_modules/stripe"));
const CommonHelper = require(path.join(root, "dist/helpers/CommonHelper")).default;
const [ORG, COMPANY] = process.argv.slice(2);
// The API's webhook address; set WEBHOOK_URL for a server other than 695.
const URL_695 = process.env.WEBHOOK_URL || "https://695api.mycountrymobile.com/api/payment/webhook/payment-status";
const h = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 12);

(async () => {
  const file = fs.readFileSync("/root/stripe-test-keys.txt", "utf8");
  const fpk = (file.match(/pk_test_[0-9A-Za-z]+/) || [])[0] || "";
  const fsk = (file.match(/sk_test_[0-9A-Za-z]+/) || [])[0] || "";
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const [[o]] = await db.query("SELECT stripe_publish_key, stripe_secret_key FROM website_settings WHERE uuid = ?", [ORG]);
  const sk = await CommonHelper.decrypt(o.stripe_secret_key);
  console.log("file keys == stored keys:", h(fpk) === h(o.stripe_publish_key.trim()) && h(fsk) === h(sk.trim()) ? "YES" : "NO");

  const r = await fetch("https://api.stripe.com/v1/tokens", { method: "POST", headers: { Authorization: "Basic " + Buffer.from(o.stripe_publish_key.trim() + ":").toString("base64") } });
  console.log("publishable key accepted by Stripe:", ((await r.json()).error || {}).code === "parameter_missing" ? "YES" : "NO");

  const stripe = new Stripe(sk);
  const eps = await stripe.webhookEndpoints.list({ limit: 100 });
  console.log("webhook endpoints in this test account:", eps.data.length);
  for (const e of eps.data) console.log("  -", e.id, e.status, e.url, "| events:", e.enabled_events.length);

  const [[c]] = await db.query("SELECT stripe_token FROM companies WHERE uuid = ?", [COMPANY]);
  const cus = c && c.stripe_token;
  if (!cus) console.log("company customer: none saved");
  else {
    try { const x = await stripe.customers.retrieve(cus); console.log("company customer exists in this test account:", x.deleted ? "DELETED" : "YES"); }
    catch (e) { console.log("company customer exists in this test account: NO (" + e.code + ")"); }
  }
  const [rows] = await db.query("SELECT stripe_token FROM companies WHERE website_uuid = ? AND stripe_token IS NOT NULL AND stripe_token <> ''", [ORG]);
  let found = 0;
  for (const row of rows) { try { const x = await stripe.customers.retrieve(row.stripe_token); if (!x.deleted) found++; } catch {} }
  console.log(`companies whose saved customer exists in this test account: ${found} of ${rows.length}`);
  await db.end();
  process.exit(0);
})().catch((e) => { console.error("check failed:", e.message); process.exit(1); });
