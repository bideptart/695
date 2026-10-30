"use strict";
/* Lifecycle notices by e-mail (fake mailer), the Stripe-mode report, and the
   go scripts' safety rules. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { makeWorld, RENEWAL, LIB } = require("./world.cjs");
const N = require(path.join(LIB, "notices.js"));
const LC = require(path.join(LIB, "lifecycle.js"));
const KIT = path.join(__dirname, "..");

const fakeMailer = (failFor = new Set()) => {
  const sent = [];
  return { sent, async send(m) { if (failFor.has(m.to)) throw new Error("smtp down"); sent.push(m); } };
};
const day = (n) => LC.plusDays(RENEWAL, n);
async function unpaidThrough(w, days, opts = {}) {
  w.gateway.declineOrg("org-acme");
  for (const n of days) { w.setToday(day(n)); await w.svc.runRenewals(day(n)); await w.svc.runLifecycle(day(n), opts); }
}

test("off by default: notices are recorded, nothing is mailed", async () => {
  const was = process.env.LICENSING_NOTICES_EMAIL;
  delete process.env.LICENSING_NOTICES_EMAIL;
  try {
    const m = fakeMailer();
    const w = makeWorld({ mailer: m });
    await unpaidThrough(w, [0]);
    assert.ok(w.org().notices.some((n) => n.kind === "past_due"));
    assert.equal(m.sent.length, 0);
    assert.equal(N.on(), false);
  } finally { if (was === undefined) delete process.env.LICENSING_NOTICES_EMAIL; else process.env.LICENSING_NOTICES_EMAIL = was; }
});

test("on: one e-mail per notice per recipient (owner + location admins), sent_at set, never twice", async () => {
  const m = fakeMailer();
  const w = makeWorld({ mailer: m });
  w.setToday(day(-7));
  await w.svc.runLifecycle(day(-7), { sendNotices: true });
  assert.deepEqual(m.sent.map((x) => x.to).sort(), ["daniel@acme.test", "maya@acme.test"], "ADMIN + MANAGER only");
  assert.match(m.sent[0].subject, /renews on November 14, 2026/);
  assert.match(m.sent[0].html, /Acme Clinic/);
  assert.ok(w.org().notices[0].sentAt);
  await w.svc.runLifecycle(day(-7), { sendNotices: true });
  assert.equal(m.sent.length, 2, "dedupe: same kind + day is never sent again");
  await unpaidThrough(w, [0, 3, 7, 8], { sendNotices: true });
  const subjects = m.sent.filter((x) => x.to === "maya@acme.test").map((x) => x.subject);
  assert.equal(subjects.filter((x) => /past due/.test(x)).length, 2, "past due days 0 and 3");
  assert.equal(subjects.filter((x) => /restricted/.test(x)).length, 2, "restricted daily (day 7, day 8)");
});

test("a mail failure is retried next run and never blocks a lifecycle move", async () => {
  const m = fakeMailer(new Set(["maya@acme.test"]));
  const w = makeWorld({ mailer: m });
  await unpaidThrough(w, [0], { sendNotices: true });
  assert.equal(w.org().subscription.state, "hold");
  const row = w.org().notices.find((n) => n.kind === "past_due");
  assert.deepEqual([!!row.sentAt, row.attempts], [false, 1]);
  await unpaidThrough(w, [7], { sendNotices: true });
  assert.equal(w.org().subscription.state, "restricted", "moved despite mail failures");
  m.send = async (x) => { m.sent.push(x); };
  await w.svc.sendNotices({ force: true, log: () => {} });
  assert.ok(w.org().notices.every((n) => n.sentAt), "retried and sent");
});

test("every lifecycle notice kind has branded text; no raw HTML from data", () => {
  for (const k of ["renewal_due", "past_due", "restricted", "suspended", "closed_export_offered", "final_release_notice", "trial_ended"]) {
    const c = N.compose(k, { orgName: "A<b>", dueDate: "2026-11-14", nextOn: "2026-11-21" });
    assert.ok(c && c.subject && c.html.includes("A&lt;b&gt;"), k);
  }
  assert.equal(N.compose("nope", {}), null);
});

test("platform mailer uses SmsController.sendNotification with template:false", async () => {
  const calls = [];
  const S = { async sendNotification(p, to, res, req, company) { calls.push({ p, to, res, req, company }); return true; } };
  await N.createPlatformMailer({ SmsController: S }).send({ companyUuid: "c1", to: "a@b.test", subject: "S", html: "<p>x</p>" });
  assert.deepEqual([calls[0].to, calls[0].company, calls[0].p.email_notification.template, calls[0].p.email_notification.subject], ["a@b.test", "c1", false, "S"]);
  await assert.rejects(() => N.createPlatformMailer({ SmsController: { sendNotification: async () => false } }).send({ to: "x", subject: "s", html: "" }));
});

test("stripe-mode report: all TEST passes; any LIVE or unknown refuses; no key in the output", async () => {
  const { report } = require(process.env.LICENSING_LIB ? path.join(LIB, "stripeModeReport.js") : path.join(KIT, "scripts", "stripe-mode-report.js"));
  const sq = (ids) => ({ QueryTypes: { SELECT: "S" }, query: async () => ids.map((company_uuid) => ({ company_uuid })) });
  const modes = { a: "test", b: "test", c: "live", d: null };
  const pay = async (id) => (modes[id] ? { mode: modes[id], publish_key: "pk_test_xyz" } : null);
  assert.equal((await report({ sequelize: sq(["a", "b"]), paymentFor: pay })).allTest, true);
  const r = await report({ sequelize: sq(["a", "c", "d"]), paymentFor: pay });
  assert.deepEqual([r.allTest, r.live, r.unknown], [false, 1, 1]);
  assert.ok(!/pk_|sk_/.test(r.lines.join()));
  assert.equal((await report({ sequelize: sq([]), paymentFor: pay })).allTest, false, "no company = not proven test");
});

test("go scripts: dry run by default, leading-newline appends, plain restart, refusals", () => {
  const sch = fs.readFileSync(path.join(KIT, "scripts/go-schedules.sh"), "utf8");
  const str = fs.readFileSync(path.join(KIT, "scripts/go-stripe-test.sh"), "utf8");
  for (const s of [sch, str]) {
    assert.ok(!/--update-env/.test(s.replace(/never --update-env/g, "")), "never --update-env");
    assert.match(s, /printf '\\n/);
    assert.ok(!/echo [^|]*>> "\$ENVF"/.test(s), "no bare echo append");
  }
  assert.match(sch, /\[ \$GO = 1 \] \|\| \{ echo; echo "DRY RUN/);
  assert.match(sch, /expiryReport\.js/);
  assert.match(sch, /--with-renewals\) RENEW=1/);
  assert.match(sch, /\[ \$RENEW = 1 \] && setv LICENSING_RENEWAL_CRON on/);
  assert.match(sch, /LICENSING_SAFE_EXPIRY\)" = "off" \] && die/);
  assert.match(str, /not every licensing company is in Stripe TEST mode/);
  assert.match(str, /\[ \$GO = 1 \] \|\| \{ echo; echo "DRY RUN/);
});
