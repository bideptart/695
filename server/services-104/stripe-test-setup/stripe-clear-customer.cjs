// Clears ONE company's saved Stripe customer id when that customer does not
// exist in the stored (test) Stripe account, so the first card creates a new
// test customer. Keeps the old id in a root-only undo file. Prints no secret.
//   node stripe-clear-customer.cjs <org uuid> <company uuid>
const path = require("path");
const fs = require("fs");
const root = process.cwd();
require(path.join(root, "node_modules/dotenv")).config({ path: path.join(root, ".env") });
const mysql = require(path.join(root, "node_modules/mysql2/promise"));
const Stripe = require(path.join(root, "node_modules/stripe"));
const CommonHelper = require(path.join(root, "dist/helpers/CommonHelper")).default;
const [ORG, COMPANY] = process.argv.slice(2);

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  const [[o]] = await db.query("SELECT stripe_secret_key FROM website_settings WHERE uuid = ?", [ORG]);
  const sk = String(await CommonHelper.decrypt(o.stripe_secret_key)).trim();
  if (!sk.startsWith("sk_test_")) { console.log("STOPPING: the stored secret key is not a test key"); process.exit(1); }
  const [[c]] = await db.query("SELECT stripe_token, website_uuid FROM companies WHERE uuid = ?", [COMPANY]);
  if (!c || c.website_uuid !== ORG) { console.log("STOPPING: company not found under this organisation"); process.exit(1); }
  if (!c.stripe_token) { console.log("nothing to do: the company has no saved customer"); process.exit(0); }
  try { await new Stripe(sk).customers.retrieve(c.stripe_token); console.log("nothing to do: the customer exists in the test account"); process.exit(0); }
  catch (e) { if (e.code !== "resource_missing") throw e; }
  const undo = `/root/stripe-customer.undo-${COMPANY.slice(0, 8)}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  fs.writeFileSync(undo, `UPDATE companies SET stripe_token = '${c.stripe_token}' WHERE uuid = '${COMPANY}';\n`, { mode: 0o600 });
  const [res] = await db.query("UPDATE companies SET stripe_token = NULL WHERE uuid = ? AND stripe_token = ?", [COMPANY, c.stripe_token]);
  console.log("cleared:", res.affectedRows === 1 ? "YES" : "NO", "| undo statement kept in:", undo);
  await db.end();
  process.exit(0);
})().catch((e) => { console.error("failed:", e.message); process.exit(1); });
