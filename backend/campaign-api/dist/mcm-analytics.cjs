/* MCM_ANALYTICS_WIRING_V1 (17 Oct 2026) - Analytics › Workforce reads real
 * figures, and campaign-api says which analytics it can answer.
 *
 * Installed as /var/www/prod/campaign-api/dist/mcm-analytics.cjs and called
 * from three places in the bundle (routes/api.ts, AgentDayRepository.ts;
 * see patch_bundle.py). Nothing in this file writes to any database.
 *
 *  1. GET|POST /api/v1/campaign/queue/analytics-capabilities
 *       { success, data: { "workforce-adherence": true, ..., reasons, service, version } }
 *     Static facts about this build; no auth needed and no company data in it.
 *
 *  2. applyAdherence(): Reports › Adherence. The agent-day summary rows were
 *     always `adherence: null, adherence_reason: "needs schedules"` because
 *     services/workforce.adherenceForDay was never called. For every person-day
 *     in the reply that has a PUBLISHED agent_schedules row, this compares the
 *     schedule's blocks with the duty history minute by minute (the existing
 *     adherenceForDay) and puts on the row:
 *        adherence, adherence_pct      minutes in adherence / scheduled minutes, %
 *        scheduled_s, in_adherence_s   seconds judged so far / seconds in adherence
 *        conformance_pct               on-duty minutes / scheduled on-queue minutes, %
 *        scheduled_on_queue_s, worked_on_queue_s
 *        exceptions[]                  { start, end, expected, actual, seconds }
 *        schedule_timezone             the zone the blocks are written in
 *     adherence_reason is removed from a row that got a number. It is kept as
 *     "needs schedules" where no published schedule exists (drafts never count),
 *     and reads "not started yet" / "nothing scheduled" for a published day with
 *     nothing to judge yet, so the page never says "needs schedules" about a day
 *     that has one.
 *     It runs at reply time, never into agent_day_rollups, so publishing or
 *     editing a schedule after a day was rolled up is reflected at once.
 *     A failure here leaves the rows exactly as they were (logged, not thrown).
 *
 *  Activity-code categories (lunch = break, vacation = time off ...) live in
 *  tenant-api's company_settings (MySQL), which campaign-api cannot read. A
 *  block is judged by: the category the page sends in `activity_categories`
 *  ({ code: category }), else an approved time_off_requests code or the
 *  "Time off" label decideTimeOff writes (= off duty), else the code's own
 *  name (services/workforce.expectedBucket: break/meal/lunch = break,
 *  time_off/unavailable/off = off duty, anything else = away from queue).
 */
'use strict';

const MARK = 'MCM_ANALYTICS_WIRING_V1';

const CAPABILITIES = {
  'workforce-adherence': true,
  'workforce-conformance': true,
  'workforce-adherence-exceptions': true,
  'workforce-coverage': true,
  'workforce-coverage-published-only': true,
  'workforce-coverage-timezone': true,
  'campaign-list-dialer-settings': true,
  'campaign-live-max-lines': true,
  'quality-topics': false,
  'quality-sentiment': false,
};

const REASONS = {
  'quality-topics':
    'No producer: nothing on this platform classifies a call\'s intent. esl-manager writes intent "unknown" (confidence 0) into every post-call transcript and sends no live intent event.',
  'quality-sentiment':
    'No working producer: esl-manager\'s Azure path publishes callcenter.call-sentiment-partial only after recognised text reaches its sentiment window, and in 138 transcription sessions (4-17 Oct 2026) it never did; every post-call transcript says "Not enough data!". live_calls rows are also deleted at hangup, so today\'s figures could not be kept even if it did.',
};

const CATEGORY_WORDS = new Set(['break', 'meal', 'lunch', 'meeting', 'training', 'off_queue_work', 'time_off', 'unavailable', 'off']);
const CODE = /^[a-z0-9_-]{1,40}$/i;

const clean = (v) => String(v == null ? '' : v).trim();

function capabilities() {
  return { ...CAPABILITIES, reasons: { ...REASONS }, service: 'campaign-api', version: MARK };
}

function register(router, path) {
  const answer = (req, res) => res.status(200).json({ success: true, data: capabilities() });
  router.get(`${path}queue/analytics-capabilities`, answer);
  router.post(`${path}queue/analytics-capabilities`, answer);
}

/* { code: category } from the request, cleaned: known category words only. */
function requestCategories(request) {
  const out = {};
  const given = request && typeof request.activity_categories === 'object' && !Array.isArray(request.activity_categories)
    ? request.activity_categories
    : {};
  for (const [code, category] of Object.entries(given)) {
    const c = clean(code).toLowerCase();
    const cat = clean(category).toLowerCase();
    if (CODE.test(c) && CATEGORY_WORDS.has(cat)) out[c] = cat;
  }
  return out;
}

const addDays = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/* The person's duty-history intervals over [start, end): their last row before
   it, then every row inside it; the same reads loadInner makes. */
async function loadIntervals(History, agentDay, people, domains, start, end, now) {
  const out = new Map();
  if (!people.length || !domains.length) return out;
  const inDomains = { domain: { $in: domains } };
  const rowsByUser = new Map();
  const agentToUser = new Map();
  people.forEach((p) => p.agents.forEach((a) => agentToUser.set(a, p.user_uuid)));
  const known = new Set(people.map((p) => p.user_uuid));
  const push = (raw, fallbackUuid) => {
    const uuid = clean(raw && raw.user_uuid) || agentToUser.get(clean(raw && raw.agent)) || fallbackUuid || '';
    if (!uuid || !known.has(uuid)) return;
    const at = raw.at instanceof Date ? raw.at.getTime() : Number(raw.at_epoch) * 1000;
    if (!Number.isFinite(at) || at <= 0) return;
    const list = rowsByUser.get(uuid) || [];
    list.push({
      agent: clean(raw.agent), user_uuid: uuid, status: clean(raw.status), reason: clean(raw.reason),
      reason_id: clean(raw.reason_id), source: clean(raw.source), at,
      ended_at: raw.ended_at instanceof Date ? raw.ended_at.getTime() : null,
    });
    rowsByUser.set(uuid, list);
  };
  const fields = 'agent user_uuid status reason reason_id source at ended_at';
  for (let i = 0; i < people.length; i += 25) {
    const chunk = people.slice(i, i + 25);
    const prior = await Promise.all(chunk.map((p) => {
      const or = [{ user_uuid: p.user_uuid }];
      if (p.agents.size) or.push({ agent: { $in: Array.from(p.agents) } });
      return History.findOne({ ...inDomains, $or: or, at: { $lt: new Date(start) } }).sort({ at: -1 }).select(fields).lean();
    }));
    prior.forEach((row, k) => row && push(row, chunk[k].user_uuid));
  }
  const or = [{ user_uuid: { $in: Array.from(known) } }];
  if (agentToUser.size) or.push({ agent: { $in: Array.from(agentToUser.keys()) } });
  const inRange = await History.find({ ...inDomains, $or: or, at: { $gte: new Date(start), $lt: new Date(end) } }).select(fields).lean();
  inRange.forEach((row) => push(row));
  rowsByUser.forEach((rows, uuid) => out.set(uuid, agentDay.chainIntervals(rows, now)));
  return out;
}

/* The adherence fields of one person-day; pure. */
function adherenceFields(workforce, blocks, intervals, dayStart, now, categories) {
  const r = workforce.adherenceForDay(blocks, intervals, dayStart, now, categories);
  const fields = {
    adherence: r.adherence_pct,
    adherence_pct: r.adherence_pct,
    scheduled_s: r.scheduled_s,
    in_adherence_s: r.in_adherence_s,
    conformance_pct: r.conformance_pct,
    scheduled_on_queue_s: r.scheduled_on_queue_s,
    worked_on_queue_s: r.worked_on_queue_s,
    exceptions: r.exceptions,
  };
  if (r.adherence_pct === null) {
    const first = blocks.length ? workforce.minutesOf(blocks[0].start) : null;
    fields.adherence_reason = first !== null && dayStart + first * 60000 > now ? 'not started yet' : 'nothing scheduled';
  }
  return fields;
}

/* Called by AgentDayRepository.summaryNow with the loaded day and the rows it
   is about to return. Mutates `out.rows` in place; never throws to the caller
   (the bundle wraps the call too). */
async function applyAdherence({ loaded, out, request, userData, agentDay, workforce, mainDB }) {
  const Schedule = mainDB && mainDB.models && mainDB.models.agent_schedule;
  const History = mainDB && mainDB.models && mainDB.models.agent_status_history;
  if (!Schedule || !History || !loaded || !out) return { measured: 0 };
  const dates = loaded.windows.map((w) => w.date);
  if (!dates.length) return { measured: 0 };

  /* Whose schedules: the same reach as the rows. */
  const role = clean(userData && userData.role).toUpperCase();
  const asked = Array.isArray(request && request.user_uuids) ? request.user_uuids.map(clean).filter(Boolean) : [];
  const partial = asked.length > 0 || Boolean(clean(request && request.queue_uuid)) || Boolean(clean(request && request.campaign_id));
  const where = { company_uuid: loaded.companyId, date: { $in: dates }, published: true };
  if (role === 'AGENT') where.user_uuid = clean(userData && userData.user_uuid);
  else if (asked.length) where.user_uuid = { $in: asked };
  else if (partial) where.user_uuid = { $in: Array.from(loaded.people.keys()) };
  const schedules = await Schedule.find(where).select('user_uuid date timezone blocks domain').lean();

  const rowsByKey = new Map();
  out.rows.forEach((row) => rowsByKey.set(`${row.user_uuid}|${row.date}`, row));
  if (!schedules.length) return { measured: 0 };

  /* Categories: the page's, then time-off codes, then the code's own name. */
  const categories = {};
  try {
    const TimeOff = mainDB.models.time_off_request;
    if (TimeOff) {
      const codes = await TimeOff.distinct('code', { company_uuid: loaded.companyId, status: 'approved' });
      codes.forEach((c) => { const k = clean(c).toLowerCase(); if (k) categories[k] = 'time_off'; });
    }
  } catch (error) {
    console.warn(`[agent-day] ${MARK}: time-off codes not read:`, (error && error.message) || error);
  }
  Object.assign(categories, requestCategories(request));

  const now = loaded.now;
  const includeScheduled = request && request.include_scheduled === true;
  const days = [];
  for (const s of schedules) {
    const uuid = clean(s.user_uuid);
    const key = `${uuid}|${s.date}`;
    const row = rowsByKey.get(key);
    if (!row && !includeScheduled) continue;
    const blocks = workforce.normaliseBlocks(s.blocks);
    const dayCats = { ...categories };
    blocks.forEach((b) => { if (!dayCats[b.code] && /^time off$/i.test(clean(b.label))) dayCats[b.code] = 'time_off'; });
    const tz = agentDay.isValidTimeZone(clean(s.timezone)) ? clean(s.timezone) : loaded.timezone;
    const dayStart = agentDay.zonedMidnightMs(s.date, tz);
    const dayEnd = agentDay.zonedMidnightMs(addDays(s.date, 1), tz);
    days.push({ uuid, key, row, date: s.date, tz, blocks, dayStart, dayEnd, cats: dayCats, domain: clean(s.domain) });
  }
  if (!days.length) return { measured: 0 };

  /* Intervals: the ones loadInner already read when they cover the day, else read here. */
  const raw = loaded.raw;
  const intervalsOf = new Map();
  const need = new Map();
  for (const d of days) {
    const covered = raw && raw.start <= d.dayStart && raw.end >= d.dayEnd && loaded.people.has(d.uuid);
    if (covered) continue;
    const span = need.get(d.uuid) || { start: d.dayStart, end: d.dayEnd };
    span.start = Math.min(span.start, d.dayStart);
    span.end = Math.max(span.end, d.dayEnd);
    need.set(d.uuid, span);
  }
  if (need.size) {
    const domains = new Set(Array.isArray(loaded.domains) ? loaded.domains : []);
    const own = clean(userData && userData.domain);
    if (own) domains.add(own);
    days.forEach((d) => d.domain && domains.add(d.domain));
    const people = Array.from(need.keys()).map((uuid) => loaded.people.get(uuid) || { user_uuid: uuid, agents: new Set() });
    let start = Infinity;
    let end = -Infinity;
    need.forEach((span) => { start = Math.min(start, span.start); end = Math.max(end, span.end); });
    const read = await loadIntervals(History, agentDay, people, Array.from(domains), start, end, now);
    need.forEach((_, uuid) => intervalsOf.set(uuid, read.get(uuid) || []));
  }

  let measured = 0;
  const added = [];
  for (const d of days) {
    const intervals = intervalsOf.has(d.uuid) ? intervalsOf.get(d.uuid) : (raw && raw.intervals.get(d.uuid)) || [];
    const fields = adherenceFields(workforce, d.blocks, intervals, d.dayStart, now, d.cats);
    fields.schedule_timezone = d.tz;
    if (typeof fields.adherence === 'number') measured += 1;
    if (d.row) {
      if (!('adherence_reason' in fields)) delete d.row.adherence_reason;
      Object.assign(d.row, fields);
    } else {
      /* A scheduled day with no duty history at all (include_scheduled): the
         person was due and never signed in. Only days already under way. */
      if (d.dayStart > now) continue;
      const person = loaded.people.get(d.uuid);
      const base = agentDay.summariseWindow([], { date: d.date, start: d.dayStart, end: d.dayEnd }, [], []);
      const extra = { user_uuid: d.uuid, name: (person && person.name) || d.uuid, extension: (person && person.extension) || '', date: d.date, ...base, no_activity: true };
      if (!('adherence_reason' in fields)) delete extra.adherence_reason;
      added.push(Object.assign(extra, fields));
    }
  }
  if (added.length) {
    for (const row of added) {
      if (out.full) { out.truncated = true; break; }
      out.push(row);
    }
    out.rows.sort((a, b) => String(a.name).localeCompare(String(b.name)) || String(a.date).localeCompare(String(b.date)));
  }
  return { measured, added: added.length, schedules: schedules.length };
}

module.exports = { MARK, CAPABILITIES, REASONS, capabilities, register, applyAdherence, adherenceFields, requestCategories, loadIntervals };
