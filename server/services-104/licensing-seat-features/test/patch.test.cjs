"use strict";
/* The dist patch itself: preconditions, drift, idempotence, backups, and that it
   touches ONLY the seven decision points (so rate cards, allowance pools, storage,
   numbers and concurrency code is byte-for-byte the same). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFileSync, spawnSync } = require("child_process");
const { KIT, dists } = require("./harness.cjs");

const PATCH = path.join(KIT, "patch_dist.py");
const EXPECTED = [
  "controllers/UserController.js",
  "controllers/VideoController.js",
  "helpers/DialTierGuard.js",
  "helpers/PlanEntitlementGuard.js",
  "helpers/licensing/seatPlan.js",
  "middlewares/AuthMiddleware.js",
  "services/PermissionTreeService.js",
];

function walk(root, rel = "", out = {}) {
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? rel + "/" + e.name : e.name;
    if (e.isDirectory()) walk(root, r, out);
    else if (!/\.bak-licensing-seat-|\.tmp-licensing-seat$/.test(e.name)) out[r] = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, r))).digest("hex");
  }
  return out;
}
const run = (dist, ...args) => spawnSync("python3", [PATCH, dist, ...args], { encoding: "utf8", env: { ...process.env, PATCH_STAMP: "T1" } });
function scratch(from) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "seat-patch-"));
  fs.cpSync(from, path.join(t, "dist"), { recursive: true });
  return path.join(t, "dist");
}

test("refuses a dist without the licensing kit (helpers/licensing) and writes nothing", () => {
  const d = scratch(dists().orig);
  fs.rmSync(path.join(d, "helpers/licensing"), { recursive: true, force: true });
  const before = walk(d);
  const r = run(d);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /helpers\/licensing is missing/);
  assert.deepEqual(walk(d), before);
  fs.rmSync(path.dirname(d), { recursive: true, force: true });
});

test("refuses when the licensing kit has no plan-status write-back (syncCompany)", () => {
  const d = scratch(dists().orig);
  const f = path.join(d, "helpers/licensing/store.sequelize.js");
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/syncCompany/g, "noSync"));
  const before = walk(d);
  const r = run(d);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /write-back/);
  assert.deepEqual(walk(d), before);
  fs.rmSync(path.dirname(d), { recursive: true, force: true });
});

test("stops on drift (one anchor changed) and writes NOTHING, not even the files before it", () => {
  const d = scratch(dists().orig);
  const f = path.join(d, "controllers/VideoController.js");
  fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("if (getCompany) {", "if (getCompany && true) {"));
  const before = walk(d);
  const r = run(d);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /validateMeeting videoFeatures/);
  assert.deepEqual(walk(d), before);
  assert.equal(fs.readdirSync(path.join(d, "middlewares")).some((n) => n.includes(".bak-licensing-seat-")), false);
  fs.rmSync(path.dirname(d), { recursive: true, force: true });
});

test("changes exactly the seven decision points + the new helper; every other file is byte-identical", () => {
  const { orig, patched } = dists();
  const a = walk(orig), b = walk(patched);
  const changed = Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]).sort();
  assert.deepEqual(changed, EXPECTED);
});

test("rate cards, allowance pools, storage, numbers, fax licence and billing code are untouched", () => {
  const { orig, patched } = dists();
  const a = walk(orig), b = walk(patched);
  const companyLevel = Object.keys(a).filter((k) => /(Sms|Fax|Plan|Media|Did|DID|Ai\/AIController|Cron|Payment|Billing|Stripe|Addon|faxLicence|SmsAllowance|CompanyUsageBilling|Number)/.test(k));
  assert.ok(companyLevel.length > 20, "found the company-level files (" + companyLevel.length + ")");
  for (const k of companyLevel) if (k !== "helpers/PlanEntitlementGuard.js") assert.equal(b[k], a[k], k + " changed");
  const all = EXPECTED.filter((f) => f !== "helpers/licensing/seatPlan.js").map((f) => fs.readFileSync(path.join(patched, f), "utf8")).join("\n");
  assert.doesNotMatch(all, /auth\.plan_uuid\s*=[^=]/, "req.auth.plan_uuid is never assigned");
  const added = all.split("\n").filter((l) => /seat_plan|seatPlan/.test(l)).join("\n");
  assert.doesNotMatch(added, /ratecard|did_count|did_entitlement|free_storage|extra_storage|call_duration|free_sms|credits|\blicenses\b|wallet|amount/i);
});

test("every new call into seatPlan sits behind mode() !== \"off\"", () => {
  const { patched } = dists();
  let guards = 0;
  for (const f of EXPECTED.filter((x) => !x.startsWith("helpers/licensing"))) {
    const lines = fs.readFileSync(path.join(patched, f), "utf8").split("\n");
    lines.forEach((l, i) => {
      if (/seatPlan"\)\.mode\(\) !== "off"/.test(l)) { guards += 1; return; }
      if (/seatPlan"\)\./.test(l)) assert.match(lines[i - 1], /seatPlan"\)\.mode\(\) !== "off"/, f + ":" + (i + 1) + " is not guarded");
    });
  }
  assert.equal(guards, 8); // A1 + C2 (return, clearCache) + B1 + E1 + F1 + G2
});

test("patched files parse, a second run changes nothing, backups are kept", () => {
  const d = scratch(dists().orig);
  assert.equal(run(d).status, 0);
  for (const f of EXPECTED) execFileSync(process.execPath, ["--check", path.join(d, f)]);
  const r2 = run(d, "--check");
  assert.match(r2.stdout, /nothing to do/);
  for (const f of EXPECTED.filter((x) => !x.startsWith("helpers/licensing"))) assert.ok(fs.existsSync(path.join(d, f + ".bak-licensing-seat-T1")), f + " backup");
  const third = walk(d);
  run(d);
  assert.deepEqual(walk(d), third);
  fs.rmSync(path.dirname(d), { recursive: true, force: true });
});

test("migration 002 is additive only", () => {
  const sql = fs.readFileSync(path.join(KIT, "migrations/002_seat_features.sql"), "utf8").replace(/--.*$/gm, "");
  assert.doesNotMatch(sql, /\b(DROP\s+(TABLE|COLUMN|INDEX)|MODIFY|CHANGE\s+COLUMN|RENAME|UPDATE|DELETE|TRUNCATE)\b/i);
  assert.match(sql, /mcm_seat_add_column\('licensing_settings', 'seat_features', 'TINYINT NOT NULL DEFAULT 0'\)/);
  assert.match(sql, /idx_cl_company_user/);
});
