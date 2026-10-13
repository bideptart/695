// Creates the 695 webhook endpoint in the stored TEST Stripe account and saves
// its signing secret (encrypted, as the API does) into the organisation.
// Refuses unless the stored secret key is a test key. Prints no secret.
//   node stripe-test-webhook.cjs <org uuid>
const path = require("path");
const fs = require("fs");
const root = process.cwd();
require(path.join(root, "node_modules/dotenv")).config({ path: path.join(root, ".env") });
const mysql = require(path.join(root, "node_modules/mysql2/promise"));
const Stripe = require(path.join(root, "node_modules/stripe"));
const CommonHelper = require(path.join(root, "dist/helpers/CommonHelper")).default;
const ORG = process.argv[2];
// The API's webhook address; set WEBHOOK_URL for a server other than 695.
const URL_695 = process.env.WEBHOOK_URL || "https://695api.mycountrymobile.com/api/payment/webhook/payment-status";
const EVENTS = [
  "payment_intent.succeeded", "payment_intent.payment_failed", "payment_intent.amount_capturable_updated",
  "checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed",
  "charge.refunded", "charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed",
  "charge.dispute.funds_withdrawn", "charge.dispute.funds_reinstated",
];

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const [[o]] = await db.query("SELECT stripe_secret_key, stripe_webhook_secret FROM website_settings WHERE uuid = ?", [ORG]);
  const sk = String(await CommonHelper.decrypt(o.stripe_secret_key)).trim();
  if (!sk.startsWith("sk_test_")) { console.log("STOPPING: the stored secret key is not a test key"); process.exit(1); }
  const stripe = new Stripe(sk);

  const existing = (await stripe.webhookEndpoints.list({ limit: 100 })).data.filter((e) => e.url === URL_695);
  if (existing.length) { console.log("STOPPING: an endpoint for 695 already exists (" + existing.map((e) => e.id).join(", ") + "); its secret cannot be read back"); process.exit(1); }

  const undo = `/root/stripe-webhook-secret.undo-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  fs.writeFileSync(undo, JSON.stringify({ org: ORG, previous_encrypted_stripe_webhook_secret: o.stripe_webhook_secret }) + "\n", { mode: 0o600 });

  const ep = await stripe.webhookEndpoints.create({ url: URL_695, enabled_events: EVENTS, description: "695 portal (test)" });
  const enc = await CommonHelper.encrypt(ep.secret);
  const [res] = await db.query("UPDATE website_settings SET stripe_webhook_secret = ? WHERE uuid = ?", [enc, ORG]);
  const [[back]] = await db.query("SELECT stripe_webhook_secret FROM website_settings WHERE uuid = ?", [ORG]);
  const ok = String(await CommonHelper.decrypt(back.stripe_webhook_secret)) === ep.secret;
  console.log("endpoint created:", ep.id, ep.status, "| events:", ep.enabled_events.length, "| livemode:", ep.livemode);
  console.log("signing secret saved:", res.affectedRows === 1 && ok ? "YES (reads back correctly)" : "NO");
  console.log("previous value kept in:", undo);
  await db.end();
  process.exit(0);
})().catch((e) => { console.error("failed:", e.message); process.exit(1); });
