"use strict";
/* The plan-expiry lifecycle of a LICENSING company: one state machine per
   company (docs/LICENSING-CONTRACT.md §5b; /home/695-web/plan-expiry-
   recommendation-1016.md, approved 28 Oct 2026). Pure: no database, no clock.

   Day N = days after the unpaid renewal date (or the trial end), minus any
   super-admin grace extension. Every day count is a per-company setting.

     before due   active      notices on days -7, -3, -1 ("renewal due")
     day 0        hold        PAST DUE (grace): everything keeps working; banner;
                              retried on every renewal run; notices days 0, 3, 7
     day 7        restricted  outgoing calls, new users, buying numbers, campaigns
                              blocked; incoming + voicemail work; admins sign in
                              to pay; daily notice
     day 30       suspended   lines "service suspended"; users cannot sign in;
                              admins only to pay. NO user is switched off
                              individually; numbers stay with the company
     day 60       closed      numbers QUARANTINED (still owned); export offered
     day 90       released    numbers back to the carrier (never resold) - only
                              after a final notice, never while a payment is
                              pending, a port-out is in progress or the company
                              is exempt

   Trials (no payment): day 0 trial_ended (calling stops, "buy a plan"),
   day 14 trial numbers back to the pool, day 30 trial data MARKED for deletion
   under the retention policy (never deleted here).

   An exempt (invoice-billed) company is never moved by the jobs.
   Paying before day 60 restores everything in one step (licensingService). */

const R = require("./rules");

const UNPAID = ["hold", "restricted", "suspended", "closed", "released"];
const ORDER = ["active", "hold", "restricted", "suspended", "closed", "released"];

const DEFAULT_LIFECYCLE = Object.freeze({
  noticeDays: [7, 3, 1],
  pastDueNoticeDays: [0, 3, 7],
  /* hold_grace_days IS the past-due grace: the day the company is restricted. */
  holdGraceDays: 7,
  suspendDay: 30,
  closeDay: 60,
  releaseDay: 90,
  finalNoticeDays: 7,
  trialNumbersDay: 14,
  trialDataDay: 30,
});

const num = (v, d) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));

function lifecycleSettings(s = {}) {
  const d = DEFAULT_LIFECYCLE;
  const days = (v, def) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n) && n >= 0) : def);
  return {
    noticeDays: days(s.noticeDays, d.noticeDays),
    pastDueNoticeDays: days(s.pastDueNoticeDays, d.pastDueNoticeDays),
    holdGraceDays: Math.max(0, num(s.holdGraceDays, d.holdGraceDays)),
    suspendDay: Math.max(0, num(s.suspendDay, d.suspendDay)),
    closeDay: Math.max(0, num(s.closeDay, d.closeDay)),
    releaseDay: Math.max(0, num(s.releaseDay, d.releaseDay)),
    finalNoticeDays: Math.max(1, num(s.finalNoticeDays, d.finalNoticeDays)),
    trialNumbersDay: Math.max(0, num(s.trialNumbersDay, d.trialNumbersDay)),
    trialDataDay: Math.max(0, num(s.trialDataDay, d.trialDataDay)),
  };
}

const plusDays = (iso, n) => R.formatDay(R.parseDay(iso) + n * 86400000);

/** The day the clock of this company counts from, and whether it is a trial. */
function anchorOf(sub, ext = 0) {
  if (!sub) return null;
  const trial = sub.state === "trial" || sub.state === "trial_ended";
  const base = trial ? sub.trialEnd || sub.renewal : sub.renewal;
  return { trial, due: base, effectiveDue: plusDays(base, Math.max(0, Number(ext) || 0)) };
}

/** Where the lifecycle says this company should be today. Never decides on
    payment: the caller re-checks the payment record first (a paid company is
    restored, not moved). */
function targetState(i) {
  const sub = i.sub;
  if (!sub) return { state: null, day: null, reason: "no subscription" };
  if (sub.state === "cancelled_pending") return { state: sub.state, day: null, reason: "" };
  const L = lifecycleSettings(i.settings);
  const a = anchorOf(sub, i.graceExtensionDays);
  const day = R.daysBetween(a.effectiveDue, i.today);
  const cur = sub.state;
  if (i.exempt) return { state: cur, day, reason: "exempt (invoice-billed): no automatic step" };
  if (a.trial) {
    if (day < 0) return { state: "trial", day, reason: "trial running" };
    const marks = [];
    if (day >= L.trialNumbersDay) marks.push("trial_numbers_pool");
    if (day >= L.trialDataDay) marks.push("trial_data_marked");
    return { state: "trial_ended", day, reason: `trial ended ${day} day(s) ago`, marks };
  }
  /* A paid/active subscription whose date has not come is not moved. */
  if (day < 0) return { state: cur === "active" ? "active" : cur, day, reason: "not due" };
  if (cur === "active") return { state: "active", day, reason: "due - the renewal job bills it first" };
  let want;
  if (day < L.holdGraceDays) want = "hold";
  else if (day < L.suspendDay) want = "restricted";
  else if (day < L.closeDay) want = "suspended";
  else if (day < L.releaseDay) want = "closed";
  else want = "released";
  /* Forward only (a move back is a payment or a super-admin undo). */
  if (ORDER.indexOf(want) < ORDER.indexOf(cur)) want = cur;
  const blockers = [];
  if (want === "released") {
    if (!i.finalNoticeOn || R.daysBetween(i.finalNoticeOn, i.today) < 1) blockers.push("no final notice sent yet");
    if (i.paymentPending) blockers.push("a payment is pending");
    if (i.portOutInProgress) blockers.push("a port-out is in progress");
    if (blockers.length) want = "closed";
  }
  return { state: want, day, reason: `day ${day} after the unpaid renewal of ${a.due}`, blockers };
}

/** Notices due today: {kind, forDate}. Idempotent by (kind, forDate). */
function noticesDue(i) {
  const sub = i.sub;
  if (!sub || i.exempt) return [];
  const L = lifecycleSettings(i.settings);
  const a = anchorOf(sub, i.graceExtensionDays);
  const day = R.daysBetween(a.effectiveDue, i.today);
  const out = [];
  if (a.trial) {
    if (day === 0) out.push("trial_ended");
    return out.map((kind) => ({ kind, forDate: i.today }));
  }
  if (day < 0 && L.noticeDays.includes(-day)) out.push("renewal_due");
  const st = i.state || sub.state;
  if (st === "hold" && L.pastDueNoticeDays.includes(day)) out.push("past_due");
  if (st === "restricted") out.push("restricted");
  if (st === "suspended" && day === L.suspendDay) out.push("suspended");
  if (st === "closed" && day === L.closeDay) out.push("closed_export_offered");
  if (st === "closed" && day >= L.releaseDay - L.finalNoticeDays && !i.finalNoticeOn) out.push("final_release_notice");
  return out.map((kind) => ({ kind, forDate: i.today }));
}

/** What companies must say in each state, so AuthMiddleware and the live
    expiry cron behave as the lifecycle says. The old planInactive /
    releaseInactiveDID never act on a licensing company (patched). */
function companyFields(sub, seats, settings) {
  if (!sub) return null;
  const L = lifecycleSettings(settings);
  const out = {
    plan_uuid: sub.mainPlanUuid, plan_duration: sub.cycle === "YEARLY" ? 12 : 1,
    licenses: seats.filter((x) => x.status !== "revoked").length,
    plan_expiration_date: sub.renewal, plan_status: "ACTIVE", is_trial: "N",
  };
  const ext = Math.max(0, Number(sub.graceExtensionDays) || 0);
  switch (sub.state) {
    case "trial":
      out.is_trial = "Y"; out.plan_expiration_date = sub.trialEnd || sub.renewal; break;
    case "trial_ended":
      /* signed in to buy a plan; the cron must not expire it */
      out.is_trial = "Y"; out.plan_expiration_date = plusDays(sub.trialEnd || sub.renewal, L.trialDataDay + ext); break;
    case "hold":
    case "restricted":
      /* everyone keeps signing in (admins pay; incoming calls work): ACTIVE up
         to the day before suspension */
      out.plan_expiration_date = plusDays(sub.renewal, Math.max(0, L.suspendDay - 1) + ext); break;
    case "suspended":
    case "closed":
    case "released":
    case "cancelled":
      /* AuthMiddleware signs users out; an admin gets the plan-renewal session
         (only the pay routes, /api/licensing renew included - patched) */
      out.plan_status = "EXPIRED"; break;
    default:
      break;
  }
  return out;
}

/** The account state the screens show (types.ts AccountState). */
function accountStateOf(state) {
  switch (state) {
    case "trial": return "trial";
    case "hold": return "hold";
    case "restricted":
    case "trial_ended": return "restricted";
    case "suspended":
    case "cancelled": return "suspended";
    case "closed":
    case "released": return "closed";
    default: return "active";
  }
}

module.exports = { DEFAULT_LIFECYCLE, UNPAID, ORDER, lifecycleSettings, anchorOf, targetState, noticesDue, companyFields, accountStateOf, plusDays };
