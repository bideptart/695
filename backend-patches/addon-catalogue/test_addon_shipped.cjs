/* What this patch actually SHIPS, checked against itself. No database, no
   running server, same discipline as test_addon_validator.cjs.

   test_addon_validator.cjs proves the schema is right, but it reads
   src/validators/AddonValidator.ts - the TypeScript source. apply.sh does
   not ship TypeScript. It ships the compiled files in dist-files/, and on
   this host compiled files are edited by hand as a matter of routine (that
   is what every patch in backend-patches/ does). So a source-only guard can
   pass while the thing that lands on 104 says something else entirely.

   This file guards the shipped artefacts instead:

     1. Every dist-file parses.
     2. The shipped compiled validator carries the same four rules the
        source-sync guard pins, so source and shipped cannot drift apart
        silently.
     3. The SQL seed is field-for-field identical to the catalogue that is
        live on 104 today (plans-billing/addons/AddonCatalogue.js). This is
        the patch's central safety claim - "nothing already sold
        disappears" - and until now nothing tested it.
     4. The sequelize-cli migration's seed says the same thing as the SQL
        seed. The two are twins for two different install paths and the
        migration's own comment asks for them to be kept in step; this is
        what notices when they are not.
     5. The anchors in patch_addon_route_mount.py appear exactly once each
        in a real compiled routers/Admin/index.js, and its idempotence
        marker is not already present.

   Run: node backend-patches/addon-catalogue/test_addon_shipped.cjs
     or: DEFAULT_API_DIR=/path/to/default-api node test_addon_shipped.cjs */
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const REPO = path.resolve(HERE, "..", "..");
const apiDir = process.env.DEFAULT_API_DIR || "/home/ucaas/UCAAS/mcm-repos/default-api";

let n = 0;
const ok = (c, why) => {
  assert(c, why);
  n++;
};

/* ---- 1. every shipped compiled file parses ---- */
const shipped = [
  "dist-files/helpers/AddonCatalogue.js",
  "dist-files/models/AddonCatalogueEntry.js",
  "dist-files/models/AddonPlanOverride.js",
  "dist-files/controllers/Admin/AdminAddonController.js",
  "dist-files/validators/AddonValidator.js",
  "dist-files/routers/Admin/addonRoute.js",
];
for (const rel of shipped) {
  const p = path.join(HERE, rel);
  ok(fs.existsSync(p), `${rel} is missing - apply.sh would scp nothing`);
  execFileSync(process.execPath, ["--check", p]);
  n++;
}

/* ---- 2. the SHIPPED validator, not just the source, carries the rules ---- */
const shippedValidator = fs.readFileSync(path.join(HERE, "dist-files/validators/AddonValidator.js"), "utf8");
ok(shippedValidator.includes(".pattern(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/)"), "the SHIPPED AddonValidator.js has lost the addon_key pattern - test_addon_validator.cjs would still pass, because it reads the .ts");
ok(shippedValidator.includes('.valid("seat", "number", "brand", "device", "account", "GB")'), "the SHIPPED AddonValidator.js per enum has drifted from source");
ok(shippedValidator.includes('.valid("INCLUDED", "ADD_ON", "NOT_AVAILABLE")'), "the SHIPPED AddonValidator.js override state enum has drifted from source");
ok(shippedValidator.includes('.valid("A", "D")'), "the SHIPPED AddonValidator.js status enum has drifted from source");

/* ---- 3. the SQL seed vs the catalogue that is live on 104 today ----

   plans-billing/addons/AddonCatalogue.js is the compiled file installed on
   104 by the prerequisite deploy. It is the real "before", so it is what
   the seed has to reproduce - not the .ts in a checkout that may have moved
   on since. */
const SEED_FIELDS = ["addon_key", "name", "price", "setup_fee", "per", "max_qty", "purchasable", "reason", "entitlement_key", "grants", "status", "sort_order"];

/* The seed is one INSERT ... SELECT with a UNION ALL per row. Split on
   top-level commas only: JSON_OBJECT('k', 1) carries a comma of its own. */
const splitTopLevel = (s) => {
  const out = [];
  let depth = 0;
  let quoted = false;
  let cur = "";
  for (const ch of s) {
    if (ch === "'") {
      quoted = !quoted;
      cur += ch;
      continue;
    }
    if (!quoted && ch === "(") depth++;
    if (!quoted && ch === ")") depth--;
    if (!quoted && ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim().replace(/[,\s]*$/, ""));
  return out;
};

const unquote = (s) => {
  const t = String(s).trim();
  if (t === "NULL") return null;
  if (/^'[\s\S]*'$/.test(t)) return t.slice(1, -1).replace(/''/g, "'");
  return t;
};

const sql = fs.readFileSync(path.join(HERE, "addon-catalogue.sql"), "utf8");
ok(/`status`\s+ENUM\('A','D'\)\s+NOT NULL DEFAULT 'A'/.test(sql), "addon_catalogue.status must default to 'A' - a 'D' default repeats the plan-status bug for a new kind of row");
ok(sql.includes("CREATE TABLE IF NOT EXISTS"), "the SQL must be safe to run twice");
ok(/WHERE NOT EXISTS \(SELECT 1 FROM `addon_catalogue` LIMIT 1\)/.test(sql), "the seed INSERT must be guarded so a second run cannot duplicate the catalogue");

const seedBlock = sql.slice(sql.indexOf("SELECT * FROM (SELECT"));
const sqlSeed = seedBlock
  .split("\n")
  .filter((l) => /^\s*(UNION ALL SELECT|\s*UUID\(\) AS uuid)/.test(l))
  .map((l) => {
    const stripped = l
      .replace(/^\s*UNION ALL SELECT\s*/, "")
      .replace(/^\s*UUID\(\) AS uuid,\s*/, "")
      .replace(/^\s*UUID\(\),\s*/, "")
      .replace(/\s+AS\s+\w+/g, "");
    const parts = splitTopLevel(stripped);
    const row = {};
    SEED_FIELDS.forEach((f, i) => {
      row[f] = unquote(parts[i]);
    });
    return row;
  });

const live = require(path.join(REPO, "backend-patches/plans-billing/addons/AddonCatalogue.js")).ADDON_CATALOGUE;
ok(Array.isArray(live) && live.length > 0, "plans-billing/addons/AddonCatalogue.js must export the catalogue that is live on 104");
ok(sqlSeed.length === live.length, `the SQL seed carries ${sqlSeed.length} rows but the live catalogue has ${live.length} - something already sold would disappear`);

/* JSON_OBJECT('intl_pool_minutes', 2000) against { intl_pool_minutes: 2000 } */
const grantsMatch = (sqlValue, liveValue) => {
  if (sqlValue === null && liveValue === null) return true;
  if (!sqlValue || !liveValue) return false;
  const pairs = [...String(sqlValue).matchAll(/'([^']+)'\s*,\s*([0-9.]+)/g)].map(([, k, v]) => [k, Number(v)]);
  if (!pairs.length || pairs.length !== Object.keys(liveValue).length) return false;
  return pairs.every(([k, v]) => Number(liveValue[k]) === v);
};

sqlSeed.forEach((row, i) => {
  const l = live[i];
  ok(row.addon_key === l.id, `seed row ${i}: addon_key ${row.addon_key} is not the live id ${l.id} - the rows are in a different order, or one was dropped`);
  ok(row.name === l.name, `seed row ${row.addon_key}: name "${row.name}" != live "${l.name}"`);
  ok(Number(row.price) === Number(l.price), `seed row ${row.addon_key}: price ${row.price} != live ${l.price} - a customer's renewal would change the moment this ships`);
  ok(Number(row.setup_fee) === Number(l.setup_fee), `seed row ${row.addon_key}: setup_fee ${row.setup_fee} != live ${l.setup_fee}`);
  ok(row.per === l.per, `seed row ${row.addon_key}: per ${row.per} != live ${l.per}`);
  ok(Number(row.max_qty) === Number(l.max_qty), `seed row ${row.addon_key}: max_qty ${row.max_qty} != live ${l.max_qty}`);
  ok((row.purchasable === "1") === Boolean(l.purchasable), `seed row ${row.addon_key}: purchasable ${row.purchasable} != live ${l.purchasable} - something unsellable would go on sale, or the reverse`);
  ok(row.reason === l.reason, `seed row ${row.addon_key}: reason differs from live`);
  ok(row.entitlement_key === l.entitlement_key, `seed row ${row.addon_key}: entitlement_key differs from live - the platform switch this add-on turns on would stop being named`);
  ok(grantsMatch(row.grants, l.grants), `seed row ${row.addon_key}: grants differ from live`);
  ok(row.status === "A", `seed row ${row.addon_key}: seeded status is ${row.status}, not 'A' - an add-on already being paid for would arrive switched off`);
});

/* ---- 4. the migration's seed says the same as the SQL seed ---- */
const migPath = path.join(apiDir, "migrations/20260918100000-addon-catalogue.js");
if (fs.existsSync(migPath)) {
  const migSrc = fs.readFileSync(migPath, "utf8");
  const start = migSrc.indexOf("const seed = [");
  ok(start !== -1, "the migration no longer declares `const seed = [` - this check needs updating with it");
  const literal = migSrc.slice(start + "const seed = ".length);
  const end = literal.indexOf("\n    ];");
  ok(end !== -1, "could not find the end of the migration's seed array");
  /* eslint-disable-next-line no-new-func */
  const migSeed = new Function(`return ${literal.slice(0, end + "\n    ]".length)};`)();
  ok(migSeed.length === sqlSeed.length, `the migration seeds ${migSeed.length} rows, the SQL seeds ${sqlSeed.length} - a fresh install and a direct deploy would not get the same catalogue`);
  migSeed.forEach((m, i) => {
    const s = sqlSeed[i];
    ok(m.addon_key === s.addon_key, `migration row ${i} is ${m.addon_key}, SQL row ${i} is ${s.addon_key}`);
    ok(m.name === s.name, `${m.addon_key}: migration name != SQL name`);
    ok(Number(m.price) === Number(s.price), `${m.addon_key}: migration price ${m.price} != SQL price ${s.price}`);
    ok(Number(m.setup_fee) === Number(s.setup_fee), `${m.addon_key}: migration setup_fee != SQL setup_fee`);
    ok(m.per === s.per, `${m.addon_key}: migration per != SQL per`);
    ok(Number(m.max_qty) === Number(s.max_qty), `${m.addon_key}: migration max_qty != SQL max_qty`);
    ok(String(m.purchasable) === String(s.purchasable), `${m.addon_key}: migration purchasable != SQL purchasable`);
    ok((m.reason ?? null) === s.reason, `${m.addon_key}: migration reason != SQL reason`);
    ok((m.entitlement_key ?? null) === s.entitlement_key, `${m.addon_key}: migration entitlement_key != SQL entitlement_key`);
    ok(grantsMatch(s.grants, m.grants ?? null), `${m.addon_key}: migration grants != SQL grants`);
  });
} else {
  console.log(`(skipped the migration-parity check: ${migPath} not found - set DEFAULT_API_DIR)`);
}

/* ---- 5. the route-mount anchors can still hold ----

   patch_addon_route_mount.py asserts each anchor appears exactly once. It
   does that on 104, at apply time, against a file this session cannot read.
   The next best thing is a real compiled router from a checkout: if the
   anchors have stopped matching a genuine build, they have stopped being
   anchors. */
const anchorSrc = fs.readFileSync(path.join(HERE, "patch_addon_route_mount.py"), "utf8");
const anchorOf = (label, re) => {
  const m = re.exec(anchorSrc);
  ok(!!m, `${label} is no longer declared in patch_addon_route_mount.py`);
  return m[1];
};
const reqAnchor = anchorOf("the require anchor", /old_req = '([^']+)\\n'/);
const mountAnchor = anchorOf("the mount anchor", /old_mount = '([^']+)\\n'/);
ok(anchorSrc.includes('marker = \'require("./addonRoute")\''), "the idempotence marker is gone - a second apply would double-mount the route");

const routerPath = path.join(apiDir, "dist/routers/Admin/index.js");
if (fs.existsSync(routerPath)) {
  const router = fs.readFileSync(routerPath, "utf8");
  const count = (h, needle) => h.split(needle).length - 1;
  ok(count(router, reqAnchor) === 1, `the require anchor appears ${count(router, reqAnchor)} times in a real compiled router, not once - patch_addon_route_mount.py would abort on 104`);
  ok(count(router, mountAnchor) === 1, `the mount anchor appears ${count(router, mountAnchor)} times in a real compiled router, not once - patch_addon_route_mount.py would abort on 104`);
  ok(!router.includes('require("./addonRoute")'), "this checkout's compiled router already mounts addonRoute - it is not a clean 'before', so it cannot prove the anchors hold");
} else {
  console.log(`(skipped the anchor check: ${routerPath} not found - set DEFAULT_API_DIR)`);
}

console.log(`${n} assertions passed`);
