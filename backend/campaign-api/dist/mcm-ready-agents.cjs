'use strict';
/*
 * MCM_DIALER_READY_AGENTS_V1 (13 Oct 2026) - who a Progressive / Predictive
 * campaign may dial for.
 *
 * The owner's rule: one agent who has joined the campaign and is Ready gets
 * one lead at a time; the next lead is dialled for them when the call is over
 * and their wrap-up has ended. Same for every other agent.
 *
 * What the dialer did (13 Oct, campaign 6ace01d14aa780d3f1bb72b2, 2 members):
 * both leads rang at once, holding agents 1000 and 7242, while the portal
 * showed "You're off duty - press Ready". DialerEngine.loadAgents counted a
 * person as free from ONE row - their Agent row on this campaign's queue -
 * and that row says "Available" from the day the campaign was created (a new
 * queue member starts Available) and from every Join / ring-claim write
 * (makeCallQueueAvailable), none of which looks at duty. So:
 *
 *   - joining was never read: Leave sends the roster DELETE
 *     (campaign_event_logs) and nothing else, and the engine never reads the
 *     roster, so a person who left, or never joined, stayed a free seat;
 *   - duty was read from a different place than the portal: the header chip
 *     and the campaign's Ready / Not ready read the person's rows on EVERY
 *     queue of the company (QueueRepository.dutySummary: when they disagree the
 *     newest row wins - the "[duty] rows disagree" warnings), the engine read
 *     only this queue's row.
 *
 * This file answers, per agent row, before the engine's own duty rules:
 *   1. joined - their user_uuid is on this campaign's roster (any
 *      campaign_event_logs row of the campaign: what Join / auto-join INSERT
 *      and Leave DELETE write);
 *   2. Ready - their duty read exactly as the portal reads it: every Agent row
 *      of theirs on the company's queues, the portal's own dutyOfRow, newest
 *      row wins on disagreement; on duty, not stopped for missed calls, and no
 *      parked change to break / off duty;
 *   3. (the registered phone is MCM_DIALER_LIVE_PHONE_V1, unchanged);
 *   4. not on a call or ringing on ANY of their queue rows, and not in
 *      wrap-up: the newest call end on any row (or a call this engine saw end)
 *      plus the wrap-up seconds is in the past.
 *
 * Fail safe: if the roster or the duty rows cannot be read, nobody on that
 * campaign is counted free this tick (nothing is dialled for them). Inbound
 * and Preview campaigns are not touched (the engine does not dial for them).
 */

const MARK = 'MCM_DIALER_READY_AGENTS_V1';
const SERVER_DIALLED = new Set(['PROGRESSIVE', 'PREDICTIVE']);

/* Ringing / on-a-call words on a queue row: the engine's ON_CALL_STATES plus
   QueueRepository.ON_CALL_STATUSES. */
const ON_CALL_WORDS = new Set(['in a queue call', 'receiving', 'busy', 'on a call', 'on-a-call', 'on queue call', 'on call']);
/* A "Receiving" (ringing) row is believed for this long after it was written;
   an abandoned ring can leave it behind for good (see QueueRepository). */
const RINGING_TRUST_SEC = 120;
const QUEUE_CACHE_MS = 15000;
const ERROR_LOG_EVERY_MS = 60000;

const clean = (v) => String(v ?? '').trim();
const lower = (v) => clean(v).toLowerCase();

/* The portal's QueueRepository.dutyOfRow, copied word for word. The engine
   passes the bundle's own function when it can, so the two cannot drift. */
function localDutyOfRow(row) {
  const status = lower(row?.status);
  const state = lower(row?.state);
  if (['logged out', 'loggedout', 'logged off'].includes(status) || ['logged out'].includes(state)) return 'off_duty';
  if (['on break', 'onbreak', 'break'].includes(status)) return 'on_break';
  if (['available', 'available (on demand)', 'available on demand'].includes(status) || ['on queue call', 'in a queue call', 'on call'].includes(status)) return 'on_duty';
  return 'off_duty';
}

/* QueueRepository.dutySummary's choice, without its warning (it would be
   logged on every 2-second tick): rows agree -> that duty; rows disagree ->
   the row with the newest last_status_change (first such row on a tie). */
function personDuty(rows, dutyOfRow) {
  const of = typeof dutyOfRow === 'function' ? dutyOfRow : localDutyOfRow;
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return { duty: 'off_duty', pending: null, missed: false, rows: 0 };
  const duties = list.map((r) => of(r));
  let duty;
  if (new Set(duties).size <= 1) duty = duties[0] ?? 'off_duty';
  else {
    const newest = list.reduce((top, r) => ((Number(r?.last_status_change) || 0) > (Number(top?.last_status_change) || 0) ? r : top), list[0]);
    duty = of(newest);
  }
  const pendingRow = list.find((r) => r?.pending_duty && typeof r.pending_duty === 'object');
  const noAnswer = list.reduce((top, r) => Math.max(top, Number(r?.no_answer_count) || 0), 0);
  const maxNoAnswer = list.reduce((top, r) => Math.max(top, Number(r?.max_no_answer) || 0), 0);
  return {
    duty,
    pending: pendingRow ? { duty: clean(pendingRow.pending_duty.duty) } : null,
    missed: maxNoAnswer > 0 && noAnswer >= maxNoAnswer,
    rows: list.length,
  };
}

/* On a call or ringing on this row, now. */
function rowBusy(row, nowSec) {
  const status = lower(row?.status);
  const state = lower(row?.state);
  const ringing = status === 'receiving' || state === 'receiving';
  const onCall = [status, state].some((w) => w !== 'receiving' && ON_CALL_WORDS.has(w));
  if (onCall) return true;
  if (!ringing) return false;
  const at = Number(row?.last_status_change) || 0;
  return at > 0 && nowSec - at <= RINGING_TRUST_SEC;
}

/* The roster: every user_uuid on any campaign_event_logs row of the campaign.
   Null when it cannot be read. */
async function readRoster(models, campaignId) {
  const Log = models?.campaign_event_logs;
  if (!Log || typeof Log.find !== 'function') throw new Error('the campaign_event_logs model is not loaded');
  if (!campaignId) throw new Error('no campaign id');
  const docs = await Log.find({ 'campaignDetail.campaignId': String(campaignId) }, { 'userDetail.user_uuid': 1 }).lean();
  const out = new Set();
  for (const doc of docs || []) {
    for (const u of Array.isArray(doc?.userDetail) ? doc.userDetail : []) {
      const id = clean(u?.user_uuid);
      if (id) out.add(id);
    }
  }
  return out;
}

const queueCache = new Map(); // company -> { at, ids }

async function companyQueueIds(models, companyId, ownQueueId, nowMs) {
  const Q = models?.queues;
  if (!Q || typeof Q.find !== 'function') throw new Error('the queues model is not loaded');
  if (!companyId) throw new Error('the campaign has no company_uuid');
  const hit = queueCache.get(companyId);
  let ids;
  if (hit && nowMs - hit.at < QUEUE_CACHE_MS) ids = hit.ids;
  else {
    const queues = await Q.find({ company_uuid: companyId }, { _id: 1 }).lean();
    ids = (queues || []).map((q) => q?._id).filter(Boolean);
    queueCache.set(companyId, { at: nowMs, ids });
  }
  /* The campaign's own queue is always one of the person's rows, so a company
     id that matched nothing still leaves the row this campaign rings. */
  if (ownQueueId && !ids.some((id) => String(id) === String(ownQueueId))) ids = ids.concat([ownQueueId]);
  return ids;
}

const DUTY_FIELDS = 'queue_uuid name status state user_detail last_status_change break_reason pending_duty no_answer_count max_no_answer last_bridge_end wrap_up_time';

/* Every Agent row of these people on the company's queues, by user_uuid. */
async function readDutyRows(models, companyId, ownQueueId, userUuids, nowMs) {
  const A = models?.Agent;
  if (!A || typeof A.find !== 'function') throw new Error('the Agent model is not loaded');
  const out = new Map();
  if (!userUuids.length) return out;
  const ids = await companyQueueIds(models, companyId, ownQueueId, nowMs);
  let q = A.find({ queue_uuid: { $in: ids }, 'user_detail.user_uuid': { $in: userUuids } });
  if (q && typeof q.select === 'function') q = q.select(DUTY_FIELDS);
  const rows = await q.lean();
  for (const r of rows || []) {
    const id = clean(r?.user_detail?.user_uuid);
    if (!id) continue;
    if (!out.has(id)) out.set(id, []);
    out.get(id).push(r);
  }
  return out;
}

/* Calls this engine saw end with an agent on them, kept on the campaign's
   live state so a pruned call still counts for its wrap-up. */
function engineCallEnds(state) {
  if (!state) return new Map();
  if (!(state.mcmReadyCallEnds instanceof Map)) state.mcmReadyCallEnds = new Map();
  const ends = state.mcmReadyCallEnds;
  const calls = typeof state.liveCalls === 'function' ? state.liveCalls() : [];
  for (const call of calls || []) {
    if (call?.status !== 'ended' || !call?.bridgedAt || !call?.endedAt) continue;
    const ext = clean(call.agentExtension);
    if (!ext) continue;
    const at = Math.floor(Number(call.endedAt) / 1000);
    if (at > (ends.get(ext) || 0)) ends.set(ext, at);
  }
  return ends;
}

const errorLoggedAt = new Map();
function logError(campaignId, what, error, nowMs) {
  const key = campaignId + '|' + what;
  if (nowMs - (errorLoggedAt.get(key) || 0) < ERROR_LOG_EVERY_MS) return;
  errorLoggedAt.set(key, nowMs);
  console.error(`[dialer] campaign ${campaignId}: ${what} could not be read, so nobody is dialled for this tick (${MARK}): ${error?.message || error}`);
}

/**
 * Read once per tick, before the agent rows are judged.
 * input: { models, state, queue, rows, repo, now }
 */
async function readyContext(input) {
  const state = input?.state || null;
  const campaign = state?.campaign || {};
  const mode = clean(campaign.dialMethod).toUpperCase();
  if (!SERVER_DIALLED.has(mode)) return { gated: false, mode };
  const nowMs = typeof input?.now === 'number' ? input.now : Date.now();
  const campaignId = clean(state?.campaignId || campaign._id);
  const repo = input?.repo || null;
  const ctx = {
    gated: true,
    mode,
    campaignId,
    nowSec: Math.floor(nowMs / 1000),
    wrapDefault: Number(campaign?.dialerSetting?.wrapup_time) || 0,
    dutyOfRow: repo && typeof repo.dutyOfRow === 'function' ? (row) => repo.dutyOfRow(row) : localDutyOfRow,
    roster: null,
    dutyRows: null,
    callEnds: engineCallEnds(state),
  };
  const models = input?.models || null;
  try {
    ctx.roster = await readRoster(models, campaignId);
  } catch (error) {
    logError(campaignId, 'the join roster', error, nowMs);
  }
  try {
    const rows = Array.isArray(input?.rows) ? input.rows : [];
    const uuids = Array.from(new Set(rows.map((r) => clean(r?.user_detail?.user_uuid)).filter(Boolean)));
    ctx.dutyRows = await readDutyRows(models, clean(campaign.company_uuid), input?.queue?._id || null, uuids, nowMs);
  } catch (error) {
    logError(campaignId, 'duty', error, nowMs);
  }
  return ctx;
}

const lastWhy = new Map(); // campaign|login -> reason, so a reason is logged once when it changes
function note(ctx, row, why) {
  const login = clean(row?.name) || clean(row?.user_detail?.extension) || '?';
  const key = ctx.campaignId + '|' + login;
  if (lastWhy.get(key) === why) return;
  lastWhy.set(key, why);
  console.log(`[dialer] campaign ${ctx.campaignId} agent ${login}: ${why} (${MARK})`);
}

/**
 * The verdict on one agent row: null when the person may be counted free
 * (the engine's own rules still apply after this), else { duty, why }.
 * busyNow: the engine already has a call of theirs up.
 */
function gate(ctx, row, busyNow) {
  if (!ctx || !ctx.gated) return null;
  const uuid = clean(row?.user_detail?.user_uuid);
  const off = (why, duty) => {
    note(ctx, row, why);
    return { duty: duty || 'offline', why };
  };
  if (!ctx.roster) return off('not dialled: the join roster could not be read');
  if (!uuid) return off('not dialled: the queue row names no person');
  if (!ctx.roster.has(uuid)) return off('not dialled: has not joined this campaign (or left it)');
  if (!ctx.dutyRows) return off('not dialled: duty could not be read');
  const mine = ctx.dutyRows.get(uuid) || [];
  if (!mine.length) return off('not dialled: no duty record on the company queues');
  const d = personDuty(mine, ctx.dutyOfRow);
  if (d.duty === 'off_duty') return off('not dialled: off duty (as the portal shows)');
  if (d.duty === 'on_break') return off('not dialled: on a break (as the portal shows)', 'break');
  if (d.missed) return off('not dialled: calls stopped after missed calls - waiting for Ready', 'break');
  if (d.pending && d.pending.duty !== 'on_duty') {
    return off('not dialled: going ' + (d.pending.duty === 'on_break' ? 'on a break' : 'off duty') + ' after this call', d.pending.duty === 'on_break' ? 'break' : 'offline');
  }
  note(ctx, row, 'joined and Ready');
  if (busyNow || mine.some((r) => rowBusy(r, ctx.nowSec))) return { duty: 'on_call', why: 'on a call or ringing' };
  const ext = clean(row?.user_detail?.extension) || clean(row?.name).split('@')[0];
  let freeAt = 0;
  for (const r of mine) {
    const end = Number(r?.last_bridge_end) || 0;
    const wrap = Number(r?.wrap_up_time) || ctx.wrapDefault;
    if (end && wrap) freeAt = Math.max(freeAt, end + wrap);
  }
  const engineEnd = ctx.callEnds instanceof Map ? ctx.callEnds.get(ext) || 0 : 0;
  const ownWrap = Number(row?.wrap_up_time) || ctx.wrapDefault;
  if (engineEnd && ownWrap) freeAt = Math.max(freeAt, engineEnd + ownWrap);
  if (freeAt && ctx.nowSec < freeAt) return { duty: 'wrap_up', why: 'in wrap-up', freeInSec: freeAt - ctx.nowSec };
  return null;
}

/* One seat per person: a queue can hold two Agent rows for one login (the
   "duplicate Agent rows"); each was a free seat, i.e. two leads for one
   person. The first row of each login is kept. */
function onePerPerson(rows) {
  if (!Array.isArray(rows)) return rows;
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = lower(row?.name) || lower(row?.user_detail?.user_uuid);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(row);
  }
  return out;
}

module.exports = {
  MARK,
  readyContext,
  gate,
  onePerPerson,
  personDuty,
  localDutyOfRow,
  rowBusy,
  _reset: () => {
    queueCache.clear();
    lastWhy.clear();
    errorLoggedAt.clear();
  },
};
