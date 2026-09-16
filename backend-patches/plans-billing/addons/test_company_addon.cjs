/* Unit tests for the add-on catalogue arithmetic and the webhook patch.
     node --test backend-patches/plans-billing/addons/test_company_addon.cjs
   The catalogue file is plain CommonJS with no Sequelize, so it loads as is.
   The patch is applied to a scratch copy of the compiled webhook (dist104/)
   when one is present, and the result must still parse. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { execFileSync } = require("node:child_process");

const C = require(path.join(__dirname, "AddonCatalogue.js"));

test("catalogue: numbers and storage are listed but not sold here", () => {
  for (const id of ["toll-free", "extra-number", "storage"]) {
    const a = C.findAddon(id);
    assert.ok(a, id);
    assert.equal(a.purchasable, false);
    assert.ok(a.reason.length > 10);
  }
  const ids = C.purchasableAddons().map((a) => a.id).sort();
  assert.deepEqual(ids, ["ai-copilot", "compliance", "international", "large-meeting", "room-device", "screen-capture", "spam-watch"]);
});

test("catalogue: lookup is case-insensitive and trims; unknown is null", () => {
  assert.equal(C.findAddon(" AI-Copilot ").id, "ai-copilot");
  assert.equal(C.findAddon("nope"), null);
  assert.equal(C.findAddon(undefined), null);
});

test("catalogue: prices match the customer-facing list", () => {
  const price = (id) => C.findAddon(id).price;
  assert.equal(price("international"), 20);
  assert.equal(price("ai-copilot"), 10);
  assert.equal(price("screen-capture"), 6);
  assert.equal(price("spam-watch"), 15);
  assert.equal(price("compliance"), 10);
  assert.equal(C.findAddon("compliance").setup_fee, 25);
  assert.equal(price("room-device"), 8);
  assert.equal(price("large-meeting"), 25);
  assert.equal(C.findAddon("large-meeting").max_qty, 1);
});

test("prorate: same rule as a seat - per day, days left, 2dp, 51 cent floor", () => {
  assert.equal(C.prorate(20, 30, 30), 20);
  assert.equal(C.prorate(20, 30, 15), 10);
  assert.equal(C.prorate(20, 30, 1), 0.67);
  assert.equal(C.prorate(6, 360, 1), 0.51, "floor");
  assert.equal(C.prorate(20, 30, 0), 0, "nothing left");
  assert.equal(C.prorate(20, 30, 45), 20, "never more than a full period");
  assert.equal(C.prorate(0, 30, 10), 0);
  assert.equal(C.prorate("x", 30, 10), 0);
});

test("quoteFor: refuses what cannot be sold, bad quantities and over the cap", () => {
  assert.equal(C.quoteFor(C.findAddon("storage"), 1, 30, 30).ok, false);
  assert.equal(C.quoteFor(null, 1, 30, 30).ok, false);
  assert.equal(C.quoteFor(C.findAddon("ai-copilot"), 0, 30, 30).ok, false);
  assert.equal(C.quoteFor(C.findAddon("ai-copilot"), 1.5, 30, 30).ok, false);
  assert.equal(C.quoteFor(C.findAddon("ai-copilot"), "3", 30, 30).ok, true, "string digits are fine");
  assert.equal(C.quoteFor(C.findAddon("large-meeting"), 2, 30, 30).ok, false, "account-wide: one only");
  assert.equal(C.quoteFor(C.findAddon("ai-copilot"), 1, 30, 0).ok, false, "period over");
});

test("quoteFor: per-unit prorated figure times qty; set-up fee whole, per unit", () => {
  const q = C.quoteFor(C.findAddon("ai-copilot"), 3, 30, 15);
  assert.equal(q.ok, true);
  assert.equal(q.prorated_unit, 5);
  assert.equal(q.actual_cost, 5);
  assert.equal(q.sub_total, 15);
  assert.equal(q.monthly_total, 30);
  assert.equal(q.entitlement_key, "advance_call_management.access.TRANSCRIPTION");

  const c = C.quoteFor(C.findAddon("compliance"), 2, 30, 15);
  assert.equal(c.prorated_unit, 5);
  assert.equal(c.setup_fee, 25);
  assert.equal(c.actual_cost, 30, "5 prorated + 25 registration");
  assert.equal(c.sub_total, 60);
  assert.equal(c.entitlement_key, null);
});

test("setDeep: creates the branch, keeps a wrapper, never mutates the input", () => {
  const tree = { ai: { IS_SHOW: true }, advance_call_management: { IS_SHOW: true, access: { RECORDING: true } } };
  const frozen = JSON.stringify(tree);
  const out = C.setDeep(tree, "advance_call_management.access.TRANSCRIPTION", true);
  assert.equal(out.advance_call_management.access.TRANSCRIPTION, true);
  assert.equal(out.advance_call_management.access.RECORDING, true, "siblings kept");
  assert.equal(out.ai.IS_SHOW, true);
  assert.equal(JSON.stringify(tree), frozen, "input untouched");

  const wrapped = { plan_features: { ai: { IS_SHOW: false } } };
  const w = C.setDeep(wrapped, "compliance.IS_SHOW", true);
  assert.deepEqual(w, { plan_features: { ai: { IS_SHOW: false }, compliance: { IS_SHOW: true } } });

  assert.deepEqual(C.setDeep(null, "a.b", true), { a: { b: true } });
  assert.deepEqual(C.setDeep("garbage", "a", 1), { a: 1 });
  assert.deepEqual(C.setDeep({ x: 1 }, "", true), { x: 1 }, "empty path is a no-op");
});

test("entitlementPatch: null where the add-on has no switch", () => {
  assert.equal(C.entitlementPatch({ a: 1 }, C.findAddon("screen-capture")), null);
  assert.equal(C.entitlementPatch({ a: 1 }, null), null);
  const p = C.entitlementPatch({}, C.findAddon("ai-copilot"));
  assert.equal(p.advance_call_management.access.TRANSCRIPTION, true);
});

test("recordShape: the row the webhook inserts, from the intent's metadata", () => {
  const row = C.recordShape({ addon_id: "spam-watch", qty: "4" }, "co-1", "u-1", "pi_123", "2026-09-15");
  assert.equal(row.addon_id, "spam-watch");
  assert.equal(row.qty, 4);
  assert.equal(row.unit_price, 15);
  assert.equal(row.per, "number");
  assert.equal(row.status, "ACTIVE");
  assert.equal(row.starts_at, "2026-09-15");
  assert.equal(row.charge_token, "pi_123");
  assert.equal(C.recordShape({ addon_id: "spam-watch", qty: 0 }, "c", "u", "pi", "d"), null);
  assert.equal(C.recordShape({ addon_id: "storage", qty: 1 }, "c", "u", "pi", "d").addon_id, "storage", "the record is what was paid for; sellability is the controller's job");
  assert.equal(C.recordShape({}, "c", "u", "pi", "d"), null);
});

test("renewalLines: active rows only, qty x unit x months, whole periods", () => {
  const rows = [
    { uuid: "a", addon_id: "ai-copilot", name: "AI Copilot", qty: 3, unit_price: "10.0000", status: "ACTIVE" },
    { uuid: "b", addon_id: "compliance", name: "Messaging compliance pack", qty: 1, unit_price: 10, status: "ACTIVE" },
    { uuid: "c", addon_id: "spam-watch", name: "Spam and robocall watch", qty: 2, unit_price: 15, status: "CANCELLED" },
    { uuid: "d", addon_id: "room-device", name: "Room and desk devices", qty: 0, unit_price: 8, status: "ACTIVE" },
  ];
  const monthly = C.renewalLines(rows, 1);
  assert.deepEqual(monthly.uuids, ["a", "b"], "cancelled and zero-qty rows do not renew");
  assert.equal(monthly.sub_total, 40);
  assert.equal(monthly.qty_total, 4);
  assert.equal(monthly.summary, "AI Copilot x 3, Messaging compliance pack x 1");
  assert.equal(monthly.lines[1].amount, 10, "no registration fee on a renewal");
  const yearly = C.renewalLines(rows, 12);
  assert.equal(yearly.sub_total, 480);
  assert.equal(yearly.lines[0].months, 12);
  assert.equal(C.renewalLines([], 1).sub_total, 0);
  assert.equal(C.renewalLines(null, "x").lines.length, 0);
});

test("expiredAt: cancelled rows whose paid time is up", () => {
  const rows = [
    { uuid: "a", status: "CANCELLED", ends_at: "2026-09-30" },
    { uuid: "b", status: "CANCELLED", ends_at: "2026-10-15" },
    { uuid: "c", status: "ACTIVE", ends_at: null },
    { uuid: "d", status: "CANCELLED", ends_at: null },
  ];
  assert.deepEqual(C.expiredAt(rows, "2026-09-30"), ["a"], "on the day counts");
  assert.deepEqual(C.expiredAt(rows, "2026-10-20T03:00:00.000Z"), ["a", "b"]);
  assert.deepEqual(C.expiredAt(rows, "2026-09-01"), []);
});

test("cron patch: adds the renewal call once and still parses", () => {
  const scratch = process.env.DIST104_CRON;
  if (!scratch || !fs.existsSync(scratch)) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "addon-cron-"));
  const out = path.join(dir, "CronController.js");
  const log = execFileSync("python3", [path.join(__dirname, "patch_addon_cron.py"), scratch, out]).toString();
  assert.match(log, /renewal call inserted/);
  execFileSync("node", ["--check", out]);
  const text = fs.readFileSync(out, "utf8");
  assert.equal((text.match(/AddonRenewal_1\.chargeHeldAddons\(/g) || []).length, 1);
  const i = text.indexOf("has renewed successfully");
  assert.ok(text.indexOf("AddonRenewal_1.chargeHeldAddons(") > i, "call sits after the success log");
  assert.match(execFileSync("python3", [path.join(__dirname, "patch_addon_cron.py"), out, out]).toString(), /already patched/);
});

test("webhook patch: applies once to the compiled controller and still parses", () => {
  const candidates = [
    process.env.PAYMENT_CONTROLLER_JS,
    path.join(process.env.HOME || "", "..", "tmp", "PaymentController.js"),
  ].filter(Boolean);
  const scratch = process.env.DIST104_PAYMENT || candidates.find((p) => fs.existsSync(p));
  if (!scratch || !fs.existsSync(scratch)) {

    return; // no compiled copy on this machine
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "addon-patch-"));
  const out = path.join(dir, "PaymentController.js");
  const log = execFileSync("python3", [path.join(__dirname, "patch_addon_webhook.py"), scratch, out]).toString();
  assert.match(log, /buy_addon branch inserted/);
  execFileSync("node", ["--check", out]);
  const text = fs.readFileSync(out, "utf8");
  assert.equal((text.match(/=== 'buy_addon'\) \{/g) || []).length, 1);
  assert.equal((text.match(/=== 'addon_renew'\) \{/g) || []).length, 1);
  assert.ok(text.includes("'did_renew', 'buy_addon', 'addon_renew']"));
  assert.ok(text.includes('require("../../models/CompanyAddon")'));
  const again = execFileSync("python3", [path.join(__dirname, "patch_addon_webhook.py"), out, out]).toString();
  assert.match(again, /already patched/);
});
