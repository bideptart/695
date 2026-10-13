// Read-only check of the Stripe keys stored for one organisation.
// Prints only key kinds, account ids and modes - never a key.
// Run from /var/www/prod/default-api so its .env and node_modules are used.
const path = require("path");
const root = process.cwd();
require(path.join(root, "node_modules/dotenv")).config({ path: path.join(root, ".env") });
const mysql = require(path.join(root, "node_modules/mysql2/promise"));
const Stripe = require(path.join(root, "node_modules/stripe"));
const CommonHelper = require(path.join(root, "dist/helpers/CommonHelper")).default;

const ORG = process.argv[2];
const kind = (v) => {
  const s = String(v || "").trim();
  if (!s) return "EMPTY";
  const m = s.match(/^(pk_live|pk_test|sk_live|sk_test|rk_live|rk_test|whsec)_/);
  if (m) return m[1];
  if (/^https?:\/\//.test(s)) return "a web address (not a key)";
  return `something else (${s.length} chars)`;
};
const acctPart = (v) => (String(v || "").match(/^(?:pk|sk|rk)_(?:live|test)_([0-9A-Za-z]{16})/) || [])[1] || "-";

(async () => {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  });
  const [rows] = await db.query(
    "SELECT uuid, stripe_account_name, stripe_publish_key, stripe_secret_key, stripe_webhook_secret, updated_at FROM website_settings WHERE uuid = ? LIMIT 1",
    [ORG],
  );
  await db.end();
  if (!rows.length) { console.log("organisation not found"); process.exit(1); }
  const r = rows[0];
  const dec = async (v) => { if (!v) return ""; try { return await CommonHelper.decrypt(v); } catch { return "(could not decrypt)"; } };
  const pk = String(r.stripe_publish_key || "").trim();
  const sk = String(await dec(r.stripe_secret_key)).trim();
  const wh = String(await dec(r.stripe_webhook_secret)).trim();

  console.log("updated_at        :", r.updated_at);
  console.log("account name      :", kind(r.stripe_account_name) === "a web address (not a key)" ? "a web address (not a name)" : "set");
  console.log("publishable field :", kind(pk), "| account part", acctPart(pk));
  console.log("secret field      :", kind(sk), "| account part", acctPart(sk));
  console.log("webhook field     :", kind(wh));

  if (/^(sk|rk)_(live|test)_/.test(sk)) {
    try {
      const acct = await new Stripe(sk).accounts.retrieve();
      console.log("Stripe says secret key belongs to:", acct.id, "| mode", sk.startsWith("sk_live") || sk.startsWith("rk_live") ? "live" : "test");
    } catch (e) {
      console.log("Stripe rejected the secret key:", e.type, "-", String(e.message).replace(/(sk|rk|pk)_(live|test)_[0-9A-Za-z*]+/g, "<key>"));
    }
  }
  console.log("publishable and secret same account:", acctPart(pk) !== "-" && acctPart(pk) === acctPart(sk) ? "YES" : "NO");
  console.log("publishable and secret same mode   :", pk.slice(3, 7) === sk.slice(3, 7) ? "YES" : "NO");
  process.exit(0);
})().catch((e) => { console.error("check failed:", e.message); process.exit(1); });
