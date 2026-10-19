'use strict';
/* MCM_CAMPAIGN_TEAM_LEADS_V1 (19 Oct 2026) - change a campaign's team without
 * re-saving the campaign, act on leads from the Leads page, keep an import
 * history, and count the leads the dialler held back for compliance.
 *
 * One file, installed twice:
 *   /var/www/prod/campaign-api/dist/mcm-campaign-team-leads.cjs   everything
 *   /var/www/prod/contact-api/dist/mcm-campaign-team-leads.cjs    logContactImport only
 * Required by the patched bundles (see patch_bundle.py / patch_contact_worker.py),
 * which pass in their own Auth, models and database handles. No npm package is
 * required here. Nothing runs unless a bundle calls it.
 *
 * 1. TEAM (owner / supervisor). campaign/upsert rewrites the queue's agent rows
 *    (deleteMany + insertMany, so every member's duty is reset) and re-runs lead
 *    assignment. These routes change only the delta:
 *      members/update    { campaignId, add: [member], remove: [user_uuid] }
 *      members/move      { fromCampaignId, toCampaignId, user_uuid }
 *      members/join-self { campaignId }    the caller adds themselves
 *    add:    campaign.members, queue.members, one Agent row and one Tier row,
 *            shaped exactly as campaignUpsert builds them. The new Agent row
 *            takes the person's current duty (On Break / Logged Out) when none
 *            of their other rows is on duty, so adding someone on a break does
 *            not put them on duty everywhere.
 *    remove: the same four, then their Preview holds go back to the pool, a
 *            lead left IN_PROCESS under them for 10+ minutes goes back to
 *            SCHEDULED (a fresher one is a call in progress and is left), the
 *            "call me back" callbacks they own in that campaign go to the team,
 *            and they come off the join roster (as the DELETE event does).
 *    A failure part-way undoes the steps already taken for that person.
 *
 * 2. LEADS (rows of the tenant `campaign_number` collection).
 *      lead/reset-attempts { campaignId?, contactIds?, phones? }   owner / supervisor
 *      lead/assign         { campaignId, contactIds, user_uuid | extension | clear }
 *      lead/callback       { campaignId, contactId | campaignNumberId, at, owner }
 *      lead/call-now       { campaignId, contactId | campaignNumberId }    PREVIEW only
 *      lead/campaign-state { campaignId?, contactIds }   agents: their own campaigns
 *
 * 3. IMPORT HISTORY. Every processed lead / contact file writes one import_log
 *    row in the main database; import/list reads them (owner / supervisor).
 *
 * 4. COMPLIANCE COUNTS. Where the dialler or the Preview hand-out holds a lead
 *    back (outside its calling hours, no consent, do-not-call) noteSkip() keeps
 *    one row per lead per reason per campaign day (compliance_skips, unique,
 *    TTL 40 days) and, only when that row is new, $inc's compliance_counters.
 *    It never throws and never waits: the dialler does not see it.
 *    compliance/report gains totals.outsideHours / heldNoConsent / dncBlocked,
 *    byCampaign and skipsByDay; dnc/prevented-today counts today's DNC holds.
 */

const MARK = 'MCM_CAMPAIGN_TEAM_LEADS_V1';
const OPEN = ['SCHEDULED', 'CALLBACK_SCHEDULED'];
const FINAL = ['COMPLETED', 'ATTEMPT_LIMIT_EXHAUSTED', 'CANCELLED'];
const STALE_IN_PROCESS_MS = 10 * 60 * 1000;
const DEFAULT_MAX_ATTEMPTS = 3;
const MAX_IDS = 500;
const MAX_PHONES = 100;
const MAX_MEMBERS = 100;
const MAX_ROWS = 5000;
const CALLBACK_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
const AHEAD_SLACK_MS = 60 * 60 * 1000;
const PAST_SLACK_MS = 60 * 1000;
const SKIPS = 'compliance_skips';
const COUNTERS = 'compliance_counters';
const IMPORTS = 'import_log';
const SKIP_TTL_SECONDS = 40 * 24 * 60 * 60;
const CONSENT_SAMPLE_MS = 10 * 60 * 1000;
const SEEN_LIMIT = 100000;
const REASONS = { hours: 'outsideHours', consent: 'heldNoConsent', dnc: 'dncBlocked' };
/* The queue-agent statuses that mean "on duty" (CampaignRepository.ON_DUTY_AGENT_STATUSES). */
const ON_DUTY = new Set(['available', 'available (on demand)', 'available on demand', 'on queue call', 'in a queue call', 'on call']);
/* Who may call each route: 'supervisor' = owners and supervisors (ADMIN,
   SUPER-ADMIN, MANAGER, SUB-ADMIN); 'team' = also an agent on that campaign. */
const POLICY = {
  'members/update': 'supervisor',
  'members/move': 'supervisor',
  'members/join-self': 'supervisor',
  'lead/reset-attempts': 'supervisor',
  'lead/assign': 'supervisor',
  'lead/callback': 'supervisor',
  'lead/call-now': 'supervisor',
  'lead/campaign-state': 'team',
  'import/list': 'supervisor',
  'dnc/prevented-today': 'supervisor',
};

const clean = (v) => (v === null || v === undefined ? '' : String(v).trim());
const lc = (v) => clean(v).toLowerCase();
const isOid = (v) => /^[a-f0-9]{24}$/i.test(clean(v));
const log = (...args) => console.log('[' + MARK + ']', ...args);
const warn = (...args) => console.error('[' + MARK + ']', ...args);
let lastWarnAt = 0;
const warnThrottled = (...args) => {
  const now = Date.now();
  if (now - lastWarnAt < 60000) return;
  lastWarnAt = now;
  warn(...args);
};

class Refusal extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    if (code) this.code = code;
  }
}

const roleColumnOf = (role) => {
  const key = clean(role).toUpperCase().replace(/_/g, '-');
  if (key === 'ADMIN' || key === 'SUPER-ADMIN' || key === 'SUPERADMIN') return 'ADMIN';
  if (key === 'MANAGER' || key === 'SUB-ADMIN') return 'SUPERVISOR';
  return 'AGENT';
};

const personName = (u) =>
  [clean(u && u.first_name), clean(u && u.last_name)].filter(Boolean).join(' ') ||
  clean(u && u.username) ||
  clean(u && u.email) ||
  clean(u && u.name) ||
  (clean(u && u.extension) ? 'Extension ' + clean(u.extension) : 'Someone');

const nativeCollection = (conn, name) => {
  if (!conn) throw new Error('no database connection');
  if (conn.db && typeof conn.db.collection === 'function') return conn.db.collection(name);
  return conn.collection(name);
};

const memberMatches = (entry, uuid) =>
  Boolean(entry && typeof entry === 'object' && uuid && (clean(entry.user_uuid) === uuid || clean(entry.value) === uuid));

/** A team member as campaign.members and queue.members keep it. */
const normalizeMember = (m, company) => {
  const out = {
    user_uuid: clean(m && (m.user_uuid || m.uuid || m.value)),
    company_uuid: clean(company) || null,
    first_name: clean(m && m.first_name) || null,
    last_name: clean(m && m.last_name) || null,
    username: clean(m && m.username) || null,
    email: clean(m && m.email) || null,
    extension: clean(m && m.extension) || null,
    role: clean(m && m.role) || null,
    domain: clean(m && m.domain) || null,
  };
  if (m && clean(m.label)) out.label = clean(m.label);
  return out;
};

/* ── days and time zones ────────────────────────────────────────────────── */

const dayFormat = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
/** 'YYYY-MM-DD' of `at` in time zone `tz` (UTC when the zone is unknown). */
const dayIn = (tz, at = new Date()) => {
  try {
    return dayFormat(clean(tz) || 'UTC').format(at);
  } catch {
    return dayFormat('UTC').format(at);
  }
};
const validZone = (tz) => {
  try {
    dayFormat(clean(tz) || 'UTC');
    return clean(tz) || 'UTC';
  } catch {
    return 'UTC';
  }
};
/** Milliseconds the zone is ahead of UTC at that moment. */
const zoneOffsetMs = (tz, at) => {
  const parts = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at).forEach((p) => { parts[p.type] = p.value; });
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
  return asUtc - (at.getTime() - at.getMilliseconds());
};
/** The moment today began in `tz`. */
const startOfDayIn = (tz, now = new Date()) => {
  const zone = validZone(tz);
  const day = dayIn(zone, now);
  const guess = Date.parse(day + 'T00:00:00Z');
  let t = guess - zoneOffsetMs(zone, new Date(guess));
  t = guess - zoneOffsetMs(zone, new Date(t));
  return new Date(t);
};

/* ── 4. compliance counts ───────────────────────────────────────────────── */

const seen = new Map();
const pending = new Set();
const consentSampledAt = new Map();
const zoneOf = new Map();
let skipIndexesAsked = false;
let importIndexAsked = false;

const quietly = (p) => Promise.resolve(p).catch((error) => warnThrottled('index not created:', error && error.message));

const ensureSkipIndexes = (db) => {
  if (skipIndexesAsked) return;
  skipIndexesAsked = true;
  try {
    const s = nativeCollection(db, SKIPS);
    const c = nativeCollection(db, COUNTERS);
    if (typeof s.createIndex === 'function') {
      quietly(s.createIndex({ campaignId: 1, leadId: 1, day: 1, reason: 1 }, { unique: true, name: 'mcm_skip_once_per_day' }));
      quietly(s.createIndex({ at: 1 }, { expireAfterSeconds: SKIP_TTL_SECONDS, name: 'mcm_skip_ttl_40d' }));
      quietly(s.createIndex({ company_uuid: 1, reason: 1, at: -1 }, { name: 'mcm_skip_company_reason_at' }));
    }
    if (typeof c.createIndex === 'function') {
      quietly(c.createIndex({ company_uuid: 1, campaignId: 1, day: 1 }, { unique: true, name: 'mcm_counter_campaign_day' }));
      quietly(c.createIndex({ company_uuid: 1, day: 1 }, { name: 'mcm_counter_company_day' }));
    }
  } catch (error) {
    warnThrottled('indexes not asked for:', error && error.message);
  }
};

/**
 * One lead held back from dialling. reason: 'hours' | 'consent' | 'dnc'.
 * ctx: { campaignId, company_uuid, leadId, timezone, now? }. Counted once per
 * lead, reason and campaign day; returns at once and never throws.
 */
const noteSkip = (reason, ctx, getMainDB) => {
  try {
    const field = REASONS[reason];
    const campaignId = clean(ctx && ctx.campaignId);
    const leadId = clean(ctx && ctx.leadId);
    const company = clean(ctx && ctx.company_uuid);
    if (!field || !campaignId || !leadId || !company || typeof getMainDB !== 'function') return false;
    const now = ctx.now instanceof Date ? ctx.now : new Date();
    /* A site that does not know the campaign's zone uses the one another site told us. */
    if (clean(ctx.timezone)) {
      if (zoneOf.size > 5000) zoneOf.clear();
      zoneOf.set(campaignId, clean(ctx.timezone));
    }
    const day = dayIn(clean(ctx.timezone) || zoneOf.get(campaignId), now);
    const key = day + '|' + campaignId + '|' + leadId + '|' + reason;
    if (seen.has(key)) return false;
    if (seen.size >= SEEN_LIMIT) seen.clear();
    seen.set(key, 1);
    const work = Promise.resolve()
      .then(async () => {
        const db = await getMainDB();
        ensureSkipIndexes(db);
        const r = await nativeCollection(db, SKIPS).updateOne(
          { campaignId, leadId, day, reason },
          { $setOnInsert: { company_uuid: company, at: now } },
          { upsert: true },
        );
        const inserted = Boolean(r && (Number(r.upsertedCount) > 0 || r.upsertedId));
        if (inserted) {
          await nativeCollection(db, COUNTERS).updateOne(
            { company_uuid: company, campaignId, day },
            { $inc: { [field]: 1 }, $set: { updatedAt: now }, $setOnInsert: { createdAt: now } },
            { upsert: true },
          );
        }
        return inserted;
      })
      .catch((error) => {
        if (error && error.code === 11000) return false;
        seen.delete(key);
        warnThrottled('a compliance count was not written:', error && error.message);
        return false;
      });
    pending.add(work);
    work.then(() => pending.delete(work));
    return true;
  } catch (error) {
    warnThrottled('noteSkip:', error && error.message);
    return false;
  }
};

/**
 * Preview never examines a lead without consent (the query leaves it out), so
 * its holds are sampled: at most once per campaign every 10 minutes, the due
 * leads without consent are counted (each once per day). Never throws.
 */
const noteConsentHeld = (Model, ctx, getMainDB) => {
  try {
    const campaignId = clean(ctx && ctx.campaignId);
    const company = clean(ctx && ctx.company_uuid);
    if (!Model || !campaignId || !company) return false;
    const now = ctx.now instanceof Date ? ctx.now : new Date();
    const last = consentSampledAt.get(campaignId) || 0;
    if (now.getTime() - last < CONSENT_SAMPLE_MS) return false;
    if (consentSampledAt.size > 5000) consentSampledAt.clear();
    consentSampledAt.set(campaignId, now.getTime());
    const work = Promise.resolve()
      .then(async () => {
        const rows = await Model.find(
          {
            campaignId: ctx.campaignObjectId || campaignId,
            company_uuid: company,
            requestStatus: { $in: OPEN },
            isDnc: false,
            'consent.status': { $ne: 'GIVEN' },
            $or: [{ startExecutionDate: null }, { startExecutionDate: { $lte: now } }],
          },
          { _id: 1 },
        ).limit(200).lean();
        (rows || []).forEach((r) => noteSkip('consent', { campaignId, company_uuid: company, timezone: ctx.timezone, leadId: String(r._id), now }, getMainDB));
        return (rows || []).length;
      })
      .catch((error) => {
        warnThrottled('consent sample failed:', error && error.message);
        return 0;
      });
    pending.add(work);
    work.then(() => pending.delete(work));
    return true;
  } catch (error) {
    warnThrottled('noteConsentHeld:', error && error.message);
    return false;
  }
};

/** Tests: wait for the counts in flight. */
const flush = async () => {
  for (let i = 0; i < 5 && pending.size; i += 1) await Promise.all(Array.from(pending));
};
const _reset = () => {
  seen.clear();
  consentSampledAt.clear();
  zoneOf.clear();
  skipIndexesAsked = false;
  importIndexAsked = false;
};

/** compliance/report: the skip counts for the same days (campaign-day keys). */
const complianceSkips = async (q, userData, getMainDB) => {
  try {
    const company = clean(userData && userData.company_uuid);
    const from = clean(q && q.from);
    const to = clean(q && q.to);
    if (!company || !from || !to) return {};
    const db = await getMainDB();
    const match = { company_uuid: company, day: { $gte: from, $lte: to } };
    if (isOid(q.campaignId)) match.campaignId = clean(q.campaignId);
    const rows = await nativeCollection(db, COUNTERS).find(match, { projection: { _id: 0 } }).limit(20000).toArray();
    const sum = { outsideHours: 0, heldNoConsent: 0, dncBlocked: 0 };
    const byCampaign = new Map();
    const byDay = [];
    for (const r of rows || []) {
      const one = { outsideHours: Number(r.outsideHours) || 0, heldNoConsent: Number(r.heldNoConsent) || 0, dncBlocked: Number(r.dncBlocked) || 0 };
      Object.keys(sum).forEach((k) => { sum[k] += one[k]; });
      const id = clean(r.campaignId);
      const acc = byCampaign.get(id) || { campaignId: id, outsideHours: 0, heldNoConsent: 0, dncBlocked: 0 };
      Object.keys(one).forEach((k) => { acc[k] += one[k]; });
      byCampaign.set(id, acc);
      byDay.push({ day: clean(r.day), campaignId: id, ...one });
    }
    const ids = Array.from(byCampaign.keys()).filter(isOid);
    const Campaign = db.models && db.models.campaign;
    const names = new Map();
    if (ids.length && Campaign && typeof Campaign.find === 'function') {
      const found = await Campaign.find({ _id: { $in: ids }, company_uuid: company }, { name: 1, dialMethod: 1 }).lean();
      (found || []).forEach((c) => names.set(String(c._id), c));
    }
    const named = (r) => ({ ...r, campaignName: (names.get(r.campaignId) || {}).name || null, dialMethod: (names.get(r.campaignId) || {}).dialMethod || null });
    if (q.totals && typeof q.totals === 'object') Object.assign(q.totals, sum);
    return {
      skips: { ...sum, counting: 'distinct leads per campaign, reason and day (the campaign’s own day)' },
      byCampaign: Array.from(byCampaign.values()).map(named).sort((a, b) => (b.outsideHours + b.heldNoConsent + b.dncBlocked) - (a.outsideHours + a.heldNoConsent + a.dncBlocked)),
      skipsByDay: byDay.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)),
    };
  } catch (error) {
    warn('compliance counts not read:', error && error.message);
    return { skips: null, byCampaign: [], skipsByDay: [] };
  }
};

/* ── 3. import history ──────────────────────────────────────────────────── */

const fileNameOf = (filePath) => {
  const base = clean(filePath).split(/[\\/]/).pop() || '';
  return base.replace(/^\d{10,}_/, '') || null;
};
const phoneDigits = (p) => clean(p).replace(/\D/g, '');
const phoneVariants = (p) => {
  const raw = clean(p);
  const d = phoneDigits(p);
  if (d.length < 7) return [];
  const last10 = d.length > 10 ? d.slice(-10) : d;
  return Array.from(new Set([raw, d, '+' + d, last10, '1' + last10, '+1' + last10].filter(Boolean)));
};
const activeDnc = (now) => ({ $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] });

/** How many of these numbers are on the company's (or the national) do-not-call list. Exact-format match. */
const countDncNumbers = async (dnc, phones, company) => {
  if (!dnc || !phones.length) return 0;
  const keyOf = new Map();
  phones.forEach((p) => {
    const d = phoneDigits(p);
    const key = d.length > 10 ? d.slice(-10) : d;
    phoneVariants(p).forEach((v) => keyOf.set(v, key));
  });
  const all = Array.from(keyOf.keys());
  const hit = new Set();
  const now = new Date();
  for (let i = 0; i < all.length; i += 1500) {
    const chunk = all.slice(i, i + 1500);
    const rows = await dnc
      .find({ phone: { $in: chunk }, $or: [{ company_uuid: company }, { company_uuid: null }], $and: [activeDnc(now)] }, { projection: { phone: 1 } })
      .limit(5000)
      .toArray();
    (rows || []).forEach((r) => { if (keyOf.has(clean(r.phone))) hit.add(keyOf.get(clean(r.phone))); });
  }
  return hit.size;
};

const writeImport = async (db, doc) => {
  const coll = nativeCollection(db, IMPORTS);
  if (!importIndexAsked && typeof coll.createIndex === 'function') {
    importIndexAsked = true;
    quietly(coll.createIndex({ company_uuid: 1, at: -1 }, { name: 'mcm_import_company_at' }));
  }
  await coll.insertOne(doc);
  return doc;
};

const listNames = async (getGroupModel, ids) => {
  const list = (Array.isArray(ids) ? ids : [ids]).map(clean).filter(isOid);
  if (!list.length) return [];
  try {
    const Group = getGroupModel ? await getGroupModel() : null;
    if (!Group || typeof Group.find !== 'function') return list.map((id) => ({ id, name: null }));
    const rows = await Group.find({ _id: { $in: list } }, { groupName: 1 }).lean();
    const byId = new Map((rows || []).map((g) => [String(g._id), clean(g.groupName) || null]));
    return list.map((id) => ({ id, name: byId.has(id) ? byId.get(id) : null }));
  } catch {
    return list.map((id) => ({ id, name: null }));
  }
};

const idSince = (ObjectId, at) => {
  if (typeof ObjectId !== 'function' || !(at instanceof Date)) return null;
  const hex = Math.floor(at.getTime() / 1000).toString(16).padStart(8, '0') + '0000000000000000';
  try {
    return new ObjectId(hex);
  } catch {
    return null;
  }
};

/** The numbers of the contacts this import created (by this person, since it started). */
const importedPhones = async (ContactModel, filter) => {
  if (!ContactModel || typeof ContactModel.find !== 'function') return [];
  const rows = await ContactModel.find(filter, { 'contact.phone': 1 }).limit(20000).lean();
  return (rows || []).map((r) => clean(r && r.contact && r.contact.phone)).filter(Boolean);
};

const importDoc = (base, stats) => {
  const added = Number(stats && stats.success) || 0;
  const duplicates = Number(stats && stats.duplicate) || 0;
  const unreadable = Number(stats && stats.fail) || 0;
  return { ...base, added, duplicates, unreadable, total: added + duplicates + unreadable };
};

/**
 * campaign-api lead/upload (LeadRepository.processLeadFile), at its end.
 * info: { filePath, userData, groupId, stats, startedAt }
 * deps: { getMainDB, getTenantDB: () => tenantDB, ObjectId }
 * Never throws.
 */
const logLeadImport = async (info, deps) => {
  try {
    const u = (info && info.userData) || {};
    const company = clean(u.company_uuid);
    if (!company) return null;
    const startedAt = info.startedAt instanceof Date ? info.startedAt : new Date();
    const groupIds = (Array.isArray(info.groupId) ? info.groupId : [info.groupId]).map(clean).filter(isOid);
    const tenant = deps.getTenantDB ? await deps.getTenantDB().catch(() => null) : null;
    let dnc = null;
    try {
      const since = idSince(deps.ObjectId, startedAt);
      if (tenant && since && Number(info.stats && info.stats.success) > 0) {
        const phones = await importedPhones(tenant.models.contact, { companyId: company, 'meta.createdBy': clean(u.user_uuid), _id: { $gte: since } });
        const main = await deps.getMainDB();
        const dncModel = main.models && main.models.dnc_number;
        dnc = await countDncNumbers(dncModel ? nativeCollection(dncModel.db || main, dncModel.collection && dncModel.collection.name ? dncModel.collection.name : 'dnc_numbers') : null, phones, company);
      } else if (info.stats) {
        dnc = 0;
      }
    } catch (error) {
      dnc = null;
      warnThrottled('import: do-not-call count skipped:', error && error.message);
    }
    const lists = await listNames(tenant ? async () => tenant.models.contact_group : null, groupIds);
    const doc = importDoc({
      company_uuid: company,
      source: 'campaign-leads',
      fileName: fileNameOf(info.filePath),
      lists,
      type: 'LEAD',
      dnc,
      by: { user_uuid: clean(u.user_uuid) || null, name: personName(u) },
      startedAt,
      at: new Date(),
      errorFile: null,
      status: 'done',
      marker: MARK,
    }, info.stats);
    await writeImport(await deps.getMainDB(), doc);
    return doc;
  } catch (error) {
    warn('import history not written:', error && error.message);
    return null;
  }
};

/**
 * contact-api contact/upload worker (ContactRepository.processContactFileOptimized),
 * in its finally. The worker's user object is camelCase (companyUuid, userUuid, userName).
 * info: { filePath, userData, belongsTo, type, stats, startedAt }
 * deps: { mainDB, getTenantDB: () => tenantDB, ObjectId }
 * Never throws.
 */
const logContactImport = async (info, deps) => {
  try {
    const u = (info && info.userData) || {};
    const company = clean(u.companyUuid || u.company_uuid);
    if (!company) return null;
    const userUuid = clean(u.userUuid || u.user_uuid);
    const startedAt = info.startedAt instanceof Date ? info.startedAt : new Date();
    const groupIds = clean(info.belongsTo).split(',').map(clean).filter(isOid);
    const main = deps.mainDB || (deps.getMainDB ? await deps.getMainDB() : null);
    const tenant = deps.getTenantDB ? await deps.getTenantDB().catch(() => null) : null;
    let dnc = null;
    try {
      const since = idSince(deps.ObjectId, startedAt);
      if (tenant && main && since && userUuid && Number(info.stats && info.stats.success) > 0) {
        const filter = { companyId: company, 'meta.createdBy': userUuid, _id: { $gte: since } };
        if (clean(info.type)) filter.type = clean(info.type);
        const phones = await importedPhones(tenant.models.contact, filter);
        dnc = await countDncNumbers(nativeCollection(main, clean(deps.dncCollection) || 'dnc_numbers'), phones, company);
      } else if (info.stats && Number(info.stats.success) === 0) {
        dnc = 0;
      }
    } catch (error) {
      dnc = null;
      warnThrottled('import: do-not-call count skipped:', error && error.message);
    }
    const lists = await listNames(tenant ? async () => tenant.models.contact_group : null, groupIds);
    const doc = importDoc({
      company_uuid: company,
      source: 'contacts',
      fileName: fileNameOf(info.filePath),
      lists,
      type: clean(info.type) || null,
      dnc,
      by: { user_uuid: userUuid || null, name: clean(u.userName) || clean(u.userFromName) || (clean(u.extension) ? 'Extension ' + clean(u.extension) : 'Someone') },
      startedAt,
      at: new Date(),
      errorFile: null,
      status: 'done',
      marker: MARK,
    }, info.stats);
    if (!main) return null;
    await writeImport(main, doc);
    return doc;
  } catch (error) {
    warn('import history not written:', error && error.message);
    return null;
  }
};

/* ── shared reads ───────────────────────────────────────────────────────── */

const CAMPAIGN_FIELDS = {
  name: 1, company_uuid: 1, members: 1, dialMethod: 1, campaignStatus: 1, queue: 1, queue_extension: 1, queue_uuid: 1,
  domain: 1, timezone: 1, country: 1, startDate: 1, endDate: 1, settings: 1, dialerSetting: 1, require_consent: 1, agentOwnedRecords: 1,
};

const parseAt = (value, now) => {
  const at = new Date(clean(value));
  if (!clean(value) || Number.isNaN(at.getTime())) return { error: 'That time cannot be read.' };
  if (at.getTime() < now.getTime() - PAST_SLACK_MS) return { error: 'Pick a time in the future.' };
  if (at.getTime() > now.getTime() + CALLBACK_AHEAD_MS + AHEAD_SLACK_MS) return { error: 'Up to 30 days ahead.' };
  return { at };
};

const heldByOther = (row, uuid, now) =>
  Boolean(clean(row && row.reservedTo) && clean(row.reservedTo) !== uuid && row.reservationExpiresAt && new Date(row.reservationExpiresAt).getTime() > now.getTime());

const lastOutcomeOf = (row) => {
  const d = row && row.disposition;
  const name = d && typeof d === 'object' ? clean(d.disposition || d.name) : clean(d);
  if (name && name !== 'No Disposition') return name;
  return clean(row && row.systemDisposition) || null;
};

/** The row of a contact to act on: an open one first (due first), then the newest. */
const pickRow = (rows) => {
  const list = (rows || []).slice();
  const rank = (r) => (OPEN.includes(clean(r.requestStatus)) ? 0 : clean(r.requestStatus) === 'NO_CONSENT' ? 1 : FINAL.includes(clean(r.requestStatus)) ? 3 : 2);
  list.sort((a, b) => {
    const d = rank(a) - rank(b);
    if (d) return d;
    if (a.isDnc !== b.isDnc) return a.isDnc ? 1 : -1;
    const ta = a.startExecutionDate ? new Date(a.startExecutionDate).getTime() : 0;
    const tb = b.startExecutionDate ? new Date(b.startExecutionDate).getTime() : 0;
    return ta - tb;
  });
  return list[0] || null;
};

/* ── routes ─────────────────────────────────────────────────────────────── */

const register = (router, path, deps) => {
  const { Auth, mongoose } = deps;
  const ObjectId = mongoose.Types.ObjectId;
  const roleColumn = deps.roleColumn || roleColumnOf;
  const CR = () => (typeof deps.CampaignRepository === 'function' && !deps.CampaignRepository.getReservationExpiryDate ? deps.CampaignRepository() : deps.CampaignRepository);
  const pacing = () => (typeof deps.pacing === 'function' ? deps.pacing() : deps.pacing);
  const jurisdictions = () => (typeof deps.jurisdictions === 'function' ? deps.jurisdictions() : deps.jurisdictions);
  const oid = (v) => new ObjectId(clean(v));

  const main = async () => {
    const db = await deps.getMainDB();
    return {
      db,
      Campaign: db.models.campaign,
      Queue: db.models.queues,
      Agent: db.models.Agent,
      Tier: db.models.Tier,
      Roster: db.models.campaign_event_logs,
    };
  };
  const tenant = async (user) => {
    const db = await deps.getTenantDB(user);
    return { db, Lead: db.models.campaign_number };
  };

  const isSupervisor = (user) => roleColumn(user && user.role) !== 'AGENT';
  const me = (user) => ({
    user_uuid: clean(user && user.user_uuid),
    extension: clean(user && user.extension),
    company: clean(user && user.company_uuid),
    name: personName(user),
  });

  const route = (name, work) => {
    const policy = POLICY[name];
    router.post(`${path}${name}`, Auth, async (req, res) => {
      try {
        const user = req.user || {};
        if (policy === 'supervisor' && !isSupervisor(user)) {
          throw new Refusal(403, 'Only owners and supervisors can do this.');
        }
        const result = await work(req.body || {}, user);
        return res.status(200).send({ success: true, data: { message: 'Success', result } });
      } catch (error) {
        const status = error instanceof Refusal ? error.status : 422;
        if (!(error instanceof Refusal)) warn(name + ':', error && error.message);
        return res.status(status).json({
          success: false,
          error: { message: (error && error.message) || 'Something went wrong.', ...(error && error.code && error instanceof Refusal ? { code: error.code } : {}) },
        });
      }
    });
  };

  const loadCampaign = async (M, id, company, label = 'campaign') => {
    if (!isOid(id)) throw new Refusal(422, `That ${label} id cannot be read.`);
    const c = await M.Campaign.findOne({ _id: oid(id), company_uuid: company }, CAMPAIGN_FIELDS).lean();
    if (!c) throw new Refusal(404, 'No campaign of yours has this id.');
    return c;
  };

  const onTeam = (campaign, uuid) => (Array.isArray(campaign && campaign.members) ? campaign.members : []).some((m) => memberMatches(m, uuid));

  /* ── team ── */

  const queueOf = async (M, campaign, company) => {
    let q = await M.Queue.findOne({ campaign_uuid: String(campaign._id) }).lean();
    if (!q && isOid(campaign.queue_uuid)) q = await M.Queue.findOne({ _id: oid(campaign.queue_uuid) }).lean();
    if (q && clean(q.company_uuid) && clean(q.company_uuid) !== company) return null;
    return q;
  };
  const queueNames = (campaign, queue, user) => {
    const fromCampaign = clean(campaign.queue);
    const domain = (fromCampaign.includes('@') ? fromCampaign.split('@').slice(1).join('@') : '') || clean(campaign.domain) || clean(queue && queue.domain) || clean(user.domain);
    const queueName = fromCampaign.includes('@') ? fromCampaign : `${clean(queue && queue.extension) || clean(campaign.queue_extension)}@${domain}`;
    return { domain, queueName };
  };

  /** The new Agent row's duty: theirs elsewhere when none of their rows is on duty. */
  const dutyFor = async (M, uuid) => {
    const rows = await M.Agent.find({ 'user_detail.user_uuid': uuid }, { status: 1, state: 1, break_reason: 1, updated_at: 1 }).lean();
    if (!rows || !rows.length) return {};
    if (rows.some((r) => ON_DUTY.has(lc(r.status)))) return {};
    const latest = rows.slice().sort((a, b) => new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime())[0];
    const st = lc(latest.status);
    if (st === 'on break') return { status: latest.status, state: clean(latest.state) || 'Idle', break_reason: latest.break_reason === undefined ? null : latest.break_reason };
    if (st === 'logged out') return { status: latest.status, state: clean(latest.state) || 'Logged Out' };
    return {};
  };

  const undoAll = async (undo) => {
    for (const step of undo.slice().reverse()) {
      try {
        await step();
      } catch (error) {
        warn('undo step failed:', error && error.message);
      }
    }
  };

  /** Adds one person. Returns { result, undo } or { skipped }. */
  const addOne = async (M, campaign, member, user, ctx) => {
    const company = clean(user.company_uuid);
    const uuid = member.user_uuid;
    if (onTeam(campaign, uuid)) return { skipped: { user_uuid: uuid, reason: 'already on the team' } };
    const undo = [];
    try {
      /* $push fails on a null list (the schema's default), so a first member is $set. */
      const pushed = Array.isArray(campaign.members)
        ? await M.Campaign.updateOne({ _id: campaign._id, company_uuid: company, 'members.user_uuid': { $ne: uuid } }, { $push: { members: member } })
        : await M.Campaign.updateOne({ _id: campaign._id, company_uuid: company, $or: [{ members: null }, { members: { $exists: false } }] }, { $set: { members: [member] } });
      if (!pushed || !Number(pushed.matchedCount ?? pushed.n ?? 0)) return { skipped: { user_uuid: uuid, reason: 'already on the team' } };
      undo.push(() => M.Campaign.updateOne({ _id: campaign._id, company_uuid: company }, { $pull: { members: { user_uuid: uuid } } }));
      const out = { user_uuid: uuid, name: personName(member), extension: member.extension, queue: null };
      const queue = ctx.queue;
      if (queue) {
        const { domain, queueName } = queueNames(campaign, queue, user);
        if (!(Array.isArray(queue.members) ? queue.members : []).some((e) => memberMatches(e, uuid))) {
          await M.Queue.updateOne({ _id: queue._id }, Array.isArray(queue.members) ? { $push: { members: member } } : { $set: { members: [member] } });
          undo.push(() => M.Queue.updateOne({ _id: queue._id }, { $pull: { members: { user_uuid: uuid } } }));
        }
        const agentName = `${member.extension}@${domain}`;
        let agentAdded = false;
        const existingAgent = await M.Agent.findOne({ queue_uuid: queue._id, name: agentName }, { _id: 1 }).lean();
        if (!existingAgent) {
          const duty = await dutyFor(M, uuid);
          /* The shape campaignUpsert inserts (plus the duty above). */
          const created = await M.Agent.create({
            queue_uuid: queue._id,
            user_detail: member,
            type: 'callback',
            name: agentName,
            contact: `user/${member.extension}_web@${domain}`,
            ...duty,
          });
          agentAdded = true;
          const createdId = created && created._id;
          undo.push(() => M.Agent.deleteOne({ _id: createdId }));
          out.duty = duty.status || 'Available';
        }
        let tierAdded = false;
        const existingTier = await M.Tier.findOne({ queue: queueName, agent: agentName }, { _id: 1 }).lean();
        if (!existingTier) {
          const level = await M.Tier.countDocuments({ queue: queueName });
          const tier = await M.Tier.create({ queue: queueName, agent: agentName, level });
          tierAdded = true;
          const tierId = tier && tier._id;
          undo.push(() => M.Tier.deleteOne({ _id: tierId }));
        }
        out.queue = { name: queueName, agentAdded, tierAdded };
      }
      campaign.members = (Array.isArray(campaign.members) ? campaign.members : []).concat([member]);
      return { result: out, undo };
    } catch (error) {
      await undoAll(undo);
      throw error;
    }
  };

  /** Takes one person off. Structural steps are undone on failure; the lead release runs after. */
  const removeOne = async (M, T, campaign, uuid, user, ctx) => {
    const company = clean(user.company_uuid);
    const existing = (Array.isArray(campaign.members) ? campaign.members : []).find((m) => memberMatches(m, uuid)) || null;
    const queue = ctx.queue;
    const inQueue = queue && (Array.isArray(queue.members) ? queue.members : []).filter((e) => memberMatches(e, uuid));
    if (!existing && !(inQueue && inQueue.length)) return { skipped: { user_uuid: uuid, reason: 'not on the team' } };
    const ext = clean((existing && existing.extension) || (inQueue && inQueue[0] && inQueue[0].extension));
    const undo = [];
    const out = { user_uuid: uuid, name: personName(existing || (inQueue && inQueue[0]) || {}), extension: ext || null, queue: null };
    try {
      if (existing) {
        await M.Campaign.updateOne({ _id: campaign._id, company_uuid: company }, { $pull: { members: { user_uuid: uuid } } });
        undo.push(() => M.Campaign.updateOne({ _id: campaign._id, company_uuid: company, 'members.user_uuid': { $ne: uuid } }, { $push: { members: existing } }));
      }
      if (queue) {
        const { domain, queueName } = queueNames(campaign, queue, user);
        if (inQueue && inQueue.length) {
          await M.Queue.updateOne({ _id: queue._id }, { $pull: { members: { user_uuid: uuid } } });
          await M.Queue.updateOne({ _id: queue._id }, { $pull: { members: { value: uuid } } });
          undo.push(() => M.Queue.updateOne({ _id: queue._id }, { $push: { members: { $each: inQueue } } }));
        }
        const agentName = ext ? `${ext}@${domain}` : null;
        const agentFilter = { queue_uuid: queue._id, $or: [{ 'user_detail.user_uuid': uuid }, ...(agentName ? [{ name: agentName }] : [])] };
        const agents = await M.Agent.find(agentFilter).lean();
        if (agents.length) {
          await M.Agent.deleteMany({ _id: { $in: agents.map((a) => a._id) } });
          undo.push(() => M.Agent.insertMany(agents));
        }
        let tiers = [];
        if (agentName) {
          tiers = await M.Tier.find({ queue: queueName, agent: agentName }).lean();
          if (tiers.length) {
            await M.Tier.deleteMany({ _id: { $in: tiers.map((t) => t._id) } });
            undo.push(() => M.Tier.insertMany(tiers));
          }
        }
        out.queue = { name: queueName, agentsRemoved: agents.length, tiersRemoved: tiers.length };
      }
    } catch (error) {
      await undoAll(undo);
      throw error;
    }
    campaign.members = (Array.isArray(campaign.members) ? campaign.members : []).filter((m) => !memberMatches(m, uuid));
    return { result: out, undo };
  };

  /** After a removal: their holds go back, their callbacks to the team, they leave the roster. */
  const releaseFor = async (M, T, campaign, out, user, now) => {
    const company = clean(user.company_uuid);
    const uuid = out.user_uuid;
    const cid = campaign._id;
    const r = { releasedHolds: 0, releasedStale: 0, keptInCall: 0, callbacksReturned: 0, ownedLeads: 0, roster: false };
    try {
      const free = { reservedTo: null, reservedAt: null, reservationExpiresAt: null };
      const a = await T.Lead.updateMany({ campaignId: cid, company_uuid: company, reservedTo: uuid, requestStatus: { $in: OPEN } }, { $set: free });
      r.releasedHolds = Number(a && (a.modifiedCount ?? a.nModified)) || 0;
      const b = await T.Lead.updateMany(
        { campaignId: cid, company_uuid: company, reservedTo: uuid, requestStatus: 'IN_PROCESS', updatedAt: { $lte: new Date(now.getTime() - STALE_IN_PROCESS_MS) } },
        { $set: { ...free, requestStatus: 'SCHEDULED', startExecutionDate: null } },
      );
      r.releasedStale = Number(b && (b.modifiedCount ?? b.nModified)) || 0;
      r.keptInCall = await T.Lead.countDocuments({ campaignId: cid, company_uuid: company, reservedTo: uuid, requestStatus: 'IN_PROCESS' });
      if (out.extension) {
        const c = await T.Lead.updateMany(
          { campaignId: cid, company_uuid: company, requestStatus: 'CALLBACK_SCHEDULED', ownerExtension: out.extension },
          { $set: { ownerExtension: null, callbackLastChange: { at: now, by: clean(user.user_uuid), byName: personName(user), action: 'returned', text: `${out.name} left the campaign team` } } },
          { strict: false },
        );
        r.callbacksReturned = Number(c && (c.modifiedCount ?? c.nModified)) || 0;
        if (campaign.agentOwnedRecords === true) {
          r.ownedLeads = await T.Lead.countDocuments({ campaignId: cid, company_uuid: company, ownerExtension: out.extension, requestStatus: 'SCHEDULED' });
        }
      }
    } catch (error) {
      warn('leads not released for', uuid, error && error.message);
      r.error = 'Some of their leads could not be released: ' + ((error && error.message) || 'unknown error');
    }
    try {
      if (M.Roster) {
        await M.Roster.updateMany({ 'campaignDetail.campaignId': String(cid) }, { $pull: { userDetail: { user_uuid: uuid } } });
        r.roster = true;
      }
    } catch (error) {
      warn('roster not updated for', uuid, error && error.message);
    }
    return r;
  };

  /* The join roster changed: tell every open screen, as campaign/event-logs does. */
  const broadcastRoster = async (M, company) => {
    try {
      if (typeof deps.publish !== 'function' || !M.Roster) return;
      const rows = await M.Roster.find({ 'campaignDetail.companyId': company }).lean();
      const Sessions = M.db.models.user_session;
      if (!Sessions) return;
      const sessions = await Sessions.find({ companyUuid: company, online: true }).select('socketId -_id').lean();
      const ids = Array.from(new Set((sessions || []).flatMap((s) => (Array.isArray(s.socketId) ? s.socketId : s.socketId ? [s.socketId] : []))));
      if (ids.length) await deps.publish('socket.emitSocketId', { socketId: ids, emitter: 'campaign-global-event-logs', payload: rows || [] });
    } catch (error) {
      warnThrottled('roster broadcast failed:', error && error.message);
    }
  };

  const memberList = (campaign) =>
    (Array.isArray(campaign.members) ? campaign.members : []).filter(Boolean).map((m) => ({ user_uuid: clean(m.user_uuid), name: personName(m), extension: clean(m.extension) || null }));

  const needsExtension = (campaign) => ['PREDICTIVE', 'PROGRESSIVE', 'PREVIEW', 'INBOUND'].includes(clean(campaign.dialMethod).toUpperCase());

  const changeTeam = async (campaignId, add, remove, user, opts = {}) => {
    const company = clean(user.company_uuid);
    const M = await main();
    const T = await tenant(user);
    const campaign = await loadCampaign(M, campaignId, company);
    const ctx = { queue: await queueOf(M, campaign, company) };
    for (const m of add) {
      if (needsExtension(campaign) && !m.extension) throw new Refusal(422, `${personName(m)} has no extension, so the campaign's queue cannot ring them.`);
    }
    const now = new Date();
    const added = [];
    const removed = [];
    const skipped = [];
    const undo = [];
    try {
      for (const uuid of remove) {
        const r = await removeOne(M, T, campaign, uuid, user, ctx);
        if (r.skipped) skipped.push(r.skipped);
        else {
          undo.push(...r.undo);
          removed.push(r.result);
        }
      }
      for (const m of add) {
        const r = await addOne(M, campaign, m, user, ctx);
        if (r.skipped) skipped.push(r.skipped);
        else {
          undo.push(...r.undo);
          added.push(r.result);
        }
      }
    } catch (error) {
      await undoAll(undo);
      throw new Refusal(500, 'The team was not changed: ' + ((error && error.message) || 'unknown error'));
    }
    for (const r of removed) Object.assign(r, await releaseFor(M, T, campaign, r, user, now));
    if (removed.length) await broadcastRoster(M, company);
    if (added.length || removed.length) {
      log(`team of campaign ${String(campaign._id)} changed by ${clean(user.user_uuid)}: +${added.length} -${removed.length}`);
    }
    const result = {
      campaignId: String(campaign._id),
      campaignName: clean(campaign.name) || null,
      campaignStatus: clean(campaign.campaignStatus) || null,
      added,
      removed,
      skipped,
      members: memberList(campaign),
      queue: ctx.queue ? { id: String(ctx.queue._id), name: queueNames(campaign, ctx.queue, user).queueName } : null,
      notified: false,
    };
    return opts.withUndo ? { result, undo } : result;
  };

  const readMembers = (list, company) => {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list)) throw new Refusal(422, 'add must be a list of people.');
    if (list.length > MAX_MEMBERS) throw new Refusal(422, `Up to ${MAX_MEMBERS} people at a time.`);
    return list.map((m) => {
      if (!m || typeof m !== 'object') throw new Refusal(422, 'Each person to add must be an object with user_uuid and extension.');
      if (clean(m.company_uuid) && clean(m.company_uuid) !== company) throw new Refusal(403, 'That person is not in your company.');
      const out = normalizeMember(m, company);
      if (!out.user_uuid) throw new Refusal(422, 'Each person to add needs a user_uuid.');
      return out;
    });
  };
  const readUuids = (list) => {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list)) throw new Refusal(422, 'remove must be a list of user_uuid.');
    if (list.length > MAX_MEMBERS) throw new Refusal(422, `Up to ${MAX_MEMBERS} people at a time.`);
    return Array.from(new Set(list.map((x) => clean(x && typeof x === 'object' ? x.user_uuid : x)).filter(Boolean)));
  };

  route('members/update', async (body, user) => {
    const company = clean(user.company_uuid);
    const add = readMembers(body.add, company);
    const remove = readUuids(body.remove);
    if (!add.length && !remove.length) throw new Refusal(422, 'Say who to add or remove.');
    const both = add.find((m) => remove.includes(m.user_uuid));
    if (both) throw new Refusal(422, `${personName(both)} is both added and removed.`);
    const seenAdd = new Set();
    const uniqueAdd = add.filter((m) => (seenAdd.has(m.user_uuid) ? false : seenAdd.add(m.user_uuid)));
    return changeTeam(body.campaignId, uniqueAdd, remove, user);
  });

  route('members/join-self', async (body, user) => {
    const company = clean(user.company_uuid);
    const m = normalizeMember({ ...user, user_uuid: user.user_uuid }, company);
    if (!m.extension) throw new Refusal(422, 'You have no extension, so calls cannot reach you here.');
    return changeTeam(body.campaignId, [m], [], user);
  });

  route('members/move', async (body, user) => {
    const company = clean(user.company_uuid);
    const uuid = clean(body.user_uuid);
    if (!uuid) throw new Refusal(422, 'Say who to move.');
    if (clean(body.fromCampaignId) === clean(body.toCampaignId)) throw new Refusal(422, 'Pick two different campaigns.');
    const M = await main();
    const from = await loadCampaign(M, body.fromCampaignId, company, 'from-campaign');
    const to = await loadCampaign(M, body.toCampaignId, company, 'to-campaign');
    const entry = (from.members || []).find((m) => memberMatches(m, uuid));
    if (!entry) throw new Refusal(422, `That person is not on ${clean(from.name) || 'that campaign'}'s team.`);
    const member = normalizeMember(entry, company);
    /* Onto the new team first, so they are never on no team; if taking them
       off the old one fails, the new seat is undone step by step. */
    let added = null;
    if (!onTeam(to, uuid)) {
      added = await changeTeam(String(to._id), [member], [], user, { withUndo: true });
    }
    try {
      const removeResult = await changeTeam(String(from._id), [], [uuid], user);
      return { user_uuid: uuid, from: removeResult, to: added ? added.result : { campaignId: String(to._id), added: [], skipped: [{ user_uuid: uuid, reason: 'already on the team' }] } };
    } catch (error) {
      if (added) await undoAll(added.undo);
      throw error;
    }
  });

  /* ── leads ── */

  const readIds = (list, label, max = MAX_IDS) => {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list)) throw new Refusal(422, `${label} must be a list.`);
    if (list.length > max) throw new Refusal(422, `Up to ${max} ${label} at a time.`);
    return Array.from(new Set(list.map(clean).filter(isOid)));
  };

  const campaignsById = async (M, ids, company) => {
    const list = Array.from(new Set(ids.map(String))).filter(isOid);
    if (!list.length) return new Map();
    const rows = await M.Campaign.find({ _id: { $in: list.map(oid) }, company_uuid: company }, CAMPAIGN_FIELDS).lean();
    return new Map((rows || []).map((c) => [String(c._id), c]));
  };

  const dncNow = async (row, company) => {
    if (row.isDnc === true) return true;
    try {
      const repo = CR();
      if (repo && typeof repo.numberIsOnDncList === 'function') return Boolean(await repo.numberIsOnDncList(row.contactNumber, company));
    } catch (error) {
      warnThrottled('do-not-call check failed:', error && error.message);
    }
    return false;
  };

  const phonePattern = (digits) => new RegExp(digits.split('').join('\\D*') + '\\D*$');

  route('lead/reset-attempts', async (body, user) => {
    const company = clean(user.company_uuid);
    const contactIds = readIds(body.contactIds, 'contactIds');
    const phones = body.phones === undefined || body.phones === null ? [] : Array.isArray(body.phones) ? body.phones : null;
    if (phones === null) throw new Refusal(422, 'phones must be a list.');
    if (phones.length > MAX_PHONES) throw new Refusal(422, `Up to ${MAX_PHONES} phones at a time.`);
    const digitList = Array.from(new Set(phones.map((p) => phoneDigits(p)).filter((d) => d.length >= 7).map((d) => (d.length > 10 ? d.slice(-10) : d))));
    if (!contactIds.length && !digitList.length) throw new Refusal(422, 'Send contactIds or phones.');
    const M = await main();
    const T = await tenant(user);
    const filter = { company_uuid: company, $or: [] };
    if (contactIds.length) filter.$or.push({ contactId: { $in: contactIds.map(oid) } });
    digitList.forEach((d) => filter.$or.push({ contactNumber: { $regex: phonePattern(d) } }));
    let only = null;
    if (body.campaignId !== undefined && body.campaignId !== null && clean(body.campaignId) !== '') {
      only = await loadCampaign(M, body.campaignId, company);
      filter.campaignId = only._id;
    }
    const rows = await T.Lead.find(filter).limit(MAX_ROWS).lean();
    const campaigns = only ? new Map([[String(only._id), only]]) : await campaignsById(M, rows.map((r) => r.campaignId), company);
    const now = new Date();
    let reset = 0;
    const skipped = [];
    const skip = (r, reason) => skipped.push({ id: String(r._id), contactId: r.contactId ? String(r.contactId) : null, campaignId: String(r.campaignId || ''), phone: clean(r.contactNumber) || null, reason });
    for (const r of rows) {
      const c = campaigns.get(String(r.campaignId));
      if (!c) { skip(r, 'campaign_gone'); continue; }
      if (clean(c.campaignStatus).toUpperCase() === 'COMPLETED') { skip(r, 'campaign_completed'); continue; }
      const status = clean(r.requestStatus);
      if (status === 'IN_PROCESS') { skip(r, 'in_call'); continue; }
      if (heldByOther(r, '', now)) { skip(r, 'on_screen'); continue; }
      if (await dncNow(r, company)) {
        if (r.isDnc !== true) await T.Lead.updateOne({ _id: r._id }, { $set: { isDnc: true } });
        skip(r, 'dnc');
        continue;
      }
      if (c.require_consent === true && clean(r.consent && r.consent.status).toUpperCase() !== 'GIVEN') { skip(r, 'no_consent'); continue; }
      const max = Math.max(1, Math.floor(Number(c.dialerSetting && c.dialerSetting.max_attempt_per_record)) || DEFAULT_MAX_ATTEMPTS);
      const keepCallback = status === 'CALLBACK_SCHEDULED';
      const set = {
        remainingCallAttempts: max,
        unreachedAttempts: 0,
        dialerUnreachedReason: null,
        systemDisposition: null,
        dialerHeldReason: null,
        ...(keepCallback ? {} : { requestStatus: 'SCHEDULED', startExecutionDate: null }),
      };
      const res = await T.Lead.updateOne({ _id: r._id, company_uuid: company, requestStatus: r.requestStatus }, { $set: set });
      if (res && Number(res.matchedCount ?? res.n ?? 0) > 0) reset += 1;
      else skip(r, 'changed');
    }
    if (reset) log(`lead/reset-attempts: ${reset} lead(s) reset by ${clean(user.user_uuid)}`);
    return { reset, skipped, matched: rows.length };
  });

  route('lead/assign', async (body, user) => {
    const company = clean(user.company_uuid);
    const contactIds = readIds(body.contactIds, 'contactIds');
    if (!contactIds.length) throw new Refusal(422, 'Send contactIds.');
    const M = await main();
    const T = await tenant(user);
    const campaign = await loadCampaign(M, body.campaignId, company);
    let owner = null;
    if (body.clear !== true) {
      const wantUuid = clean(body.user_uuid);
      const wantExt = clean(body.extension);
      if (!wantUuid && !wantExt) throw new Refusal(422, 'Say who to assign them to (user_uuid or extension), or clear: true.');
      const m = (campaign.members || []).find((x) => x && ((wantUuid && memberMatches(x, wantUuid)) || (!wantUuid && wantExt && clean(x.extension) === wantExt)));
      if (!m) throw new Refusal(422, "That person is not on this campaign's team.");
      if (!clean(m.extension)) throw new Refusal(422, 'That person has no extension, so the dialler cannot offer leads to them.');
      owner = { user_uuid: clean(m.user_uuid), extension: clean(m.extension), name: personName(m) };
    }
    const rows = await T.Lead.find({ campaignId: campaign._id, company_uuid: company, contactId: { $in: contactIds.map(oid) } }, { _id: 1, contactId: 1, requestStatus: 1, contactNumber: 1 }).limit(MAX_ROWS).lean();
    const skipped = [];
    const ids = [];
    rows.forEach((r) => {
      if (FINAL.includes(clean(r.requestStatus))) skipped.push({ id: String(r._id), contactId: String(r.contactId), reason: 'closed' });
      else ids.push(r._id);
    });
    const found = new Set(rows.map((r) => String(r.contactId)));
    contactIds.filter((id) => !found.has(id)).forEach((id) => skipped.push({ id: null, contactId: id, reason: 'not_in_campaign' }));
    let assigned = 0;
    if (ids.length) {
      const res = await T.Lead.updateMany({ _id: { $in: ids }, company_uuid: company }, { $set: { ownerExtension: owner ? owner.extension : null } });
      assigned = Number(res && (res.matchedCount ?? res.n ?? res.modifiedCount)) || 0;
    }
    const honoured = campaign.agentOwnedRecords === true;
    return {
      assigned,
      skipped,
      owner,
      honoured,
      note: honoured
        ? null
        : "This campaign does not have agent-owned records switched on, so the owner is kept but only callbacks follow it; ordinary leads still go to whoever is free.",
    };
  });

  const findLead = async (T, campaign, company, body) => {
    if (isOid(body.campaignNumberId)) {
      const row = await T.Lead.findOne({ _id: oid(body.campaignNumberId), campaignId: campaign._id, company_uuid: company }).lean();
      if (!row) throw new Refusal(404, 'That lead is not in this campaign.');
      return row;
    }
    if (!isOid(body.contactId)) throw new Refusal(422, 'Send contactId or campaignNumberId.');
    const rows = await T.Lead.find({ campaignId: campaign._id, company_uuid: company, contactId: oid(body.contactId) }).limit(50).lean();
    const row = pickRow(rows);
    if (!row) throw new Refusal(404, 'That contact is not in this campaign.');
    return row;
  };

  route('lead/callback', async (body, user) => {
    const company = clean(user.company_uuid);
    const who = me(user);
    const now = new Date();
    const when = parseAt(body.at, now);
    if (when.error) throw new Refusal(422, when.error);
    const ownerWord = clean(body.owner || 'ANYONE').toUpperCase();
    if (!['ME', 'ANYONE'].includes(ownerWord)) throw new Refusal(422, "owner must be 'ME' or 'ANYONE'.");
    if (ownerWord === 'ME' && !who.extension) throw new Refusal(422, 'You have no extension, so a callback cannot be booked to you.');
    const M = await main();
    const T = await tenant(user);
    const campaign = await loadCampaign(M, body.campaignId, company);
    if (clean(campaign.campaignStatus).toUpperCase() === 'COMPLETED') throw new Refusal(409, 'This campaign is completed; nothing will call them back.', 'CAMPAIGN_COMPLETED');
    const row = await findLead(T, campaign, company, body);
    if (await dncNow(row, company)) throw new Refusal(409, 'This number is on the do-not-call list, so a callback cannot be booked.', 'LEAD_DNC');
    const status = clean(row.requestStatus);
    if (status === 'IN_PROCESS') throw new Refusal(409, 'The dialler is calling this contact right now. Try again when the call is over.', 'LEAD_IN_CALL');
    if (status === 'NO_CONSENT') throw new Refusal(409, 'This campaign needs consent on file before it calls them, and there is none.', 'NO_CONSENT');
    if (heldByOther(row, who.user_uuid, now)) throw new Refusal(409, 'Somebody has this contact on screen right now.', 'HELD_BY_OTHER');
    /* What notes-disposition/save writes for a booked callback ... */
    const set = {
      startExecutionDate: when.at,
      requestStatus: 'CALLBACK_SCHEDULED',
      ownerExtension: ownerWord === 'ME' ? who.extension : null,
      /* ... plus what a booking without a call needs: no stale hold of the caller's, and the record of who booked it. */
      callbackLastChange: { at: now, by: who.user_uuid, byName: who.name, action: 'booked', text: ownerWord === 'ME' ? 'Booked to ' + who.name : 'Booked for the team' },
      ...(clean(row.reservedTo) === who.user_uuid ? { reservedTo: null, reservedAt: null, reservationExpiresAt: null } : {}),
    };
    const res = await T.Lead.updateOne(
      {
        _id: row._id,
        company_uuid: company,
        requestStatus: row.requestStatus,
        isDnc: { $ne: true },
        $or: [{ reservedTo: null }, { reservedTo: '' }, { reservationExpiresAt: null }, { reservationExpiresAt: { $lte: now } }, { reservedTo: who.user_uuid }],
      },
      {
        $set: set,
        /* At 0 attempts an unanswered callback would be neither retried nor closed. */
        $max: { remainingCallAttempts: 1 },
        $push: {
          notes: {
            note: `Callback booked by ${who.name} for ${when.at.toISOString()}${ownerWord === 'ME' ? '' : ' (anyone on the team)'}`,
            name: who.name, extension: who.extension || '-', user_uuid: who.user_uuid || '-', source: 'LEAD', createdAt: now,
          },
        },
      },
      { strict: false },
    );
    if (!res || !Number(res.matchedCount ?? res.n ?? 0)) throw new Refusal(409, 'This contact changed a moment ago. Refresh and try again.', 'CHANGED');
    return {
      id: String(row._id),
      campaignNumberId: String(row._id),
      campaignId: String(campaign._id),
      contactId: row.contactId ? String(row.contactId) : null,
      contactNumber: clean(row.contactNumber) || null,
      at: when.at.toISOString(),
      owner: ownerWord,
      ownerExtension: set.ownerExtension,
      requestStatus: 'CALLBACK_SCHEDULED',
    };
  });

  route('lead/call-now', async (body, user) => {
    const company = clean(user.company_uuid);
    const who = me(user);
    if (!who.extension) throw new Refusal(422, 'You have no extension, so you cannot place the call.', 'NO_EXTENSION');
    const now = new Date();
    const M = await main();
    const T = await tenant(user);
    const campaign = await loadCampaign(M, body.campaignId, company);
    const ctxSkip = { campaignId: String(campaign._id), company_uuid: company, timezone: campaign.timezone };
    if (clean(campaign.dialMethod).toUpperCase() !== 'PREVIEW') throw new Refusal(409, 'Call now is for preview campaigns; this one dials by itself.', 'NOT_PREVIEW');
    if (clean(campaign.campaignStatus).toUpperCase() !== 'PROCESSING') throw new Refusal(409, 'This campaign is not running. Start it first.', 'CAMPAIGN_NOT_RUNNING');
    const row = await findLead(T, campaign, company, body);
    const status = clean(row.requestStatus);
    if (await dncNow(row, company)) {
      if (row.isDnc !== true) await T.Lead.updateOne({ _id: row._id }, { $set: { isDnc: true } });
      noteSkip('dnc', { ...ctxSkip, leadId: String(row._id) }, deps.getMainDB);
      throw new Refusal(409, 'This number is on the do-not-call list.', 'LEAD_DNC');
    }
    if (status === 'IN_PROCESS') throw new Refusal(409, 'This contact is being called right now.', 'LEAD_IN_CALL');
    if (status === 'COMPLETED' || status === 'CANCELLED') throw new Refusal(409, 'This lead is finished.', 'LEAD_CLOSED');
    if (status === 'ERROR') throw new Refusal(409, 'This lead was parked after calls that never reached the number. Reset its attempts first.', 'LEAD_PARKED');
    if (status === 'ATTEMPT_LIMIT_EXHAUSTED' || !(Number(row.remainingCallAttempts) > 0)) throw new Refusal(409, 'Every attempt on this lead has been used. Reset its attempts first.', 'ATTEMPTS_USED');
    if (status === 'NO_CONSENT' || (campaign.require_consent === true && clean(row.consent && row.consent.status).toUpperCase() !== 'GIVEN')) {
      noteSkip('consent', { ...ctxSkip, leadId: String(row._id) }, deps.getMainDB);
      throw new Refusal(409, 'This campaign only calls contacts with consent on file, and this one has none.', 'NO_CONSENT');
    }
    if (!OPEN.includes(status)) throw new Refusal(409, 'This lead cannot be called now.', 'LEAD_UNAVAILABLE');
    if (heldByOther(row, who.user_uuid, now)) throw new Refusal(409, 'Another agent has this contact on screen right now.', 'HELD_BY_OTHER');
    const P = pacing();
    const window = P && typeof P.operatingWindow === 'function' ? P.operatingWindow(campaign, now) : { open: true };
    if (!window.open) throw new Refusal(409, window.reason || "Outside the campaign's calling hours.", 'OUTSIDE_HOURS');
    const J = jurisdictions();
    const lead = J && typeof J.leadCallingWindow === 'function' ? J.leadCallingWindow(row.contactNumber, campaign.country, now) : { open: true };
    if (!lead.open) {
      noteSkip('hours', { ...ctxSkip, leadId: String(row._id) }, deps.getMainDB);
      throw new Refusal(409, lead.reason || 'Outside the calling hours for this number.', 'OUTSIDE_HOURS');
    }
    const repo = CR();
    const until = repo && typeof repo.getReservationExpiryDate === 'function'
      ? repo.getReservationExpiryDate(campaign.dialerSetting)
      : new Date(now.getTime() + 150 * 1000);
    /* The other leads waiting in the caller's Preview buffer go back to the pool,
       so the one asked for is the one on their screen (the hand-out lists holds
       oldest first). A lead in a call is not touched. */
    await T.Lead.updateMany(
      { campaignId: campaign._id, company_uuid: company, reservedTo: who.user_uuid, _id: { $ne: row._id }, requestStatus: { $in: OPEN } },
      { $set: { reservedTo: null, reservedAt: null, reservationExpiresAt: null } },
    );
    /* The claim the Preview hand-out makes (reserveRealtimeLeadBuffer), atomic. */
    const res = await T.Lead.updateOne(
      {
        _id: row._id,
        campaignId: campaign._id,
        company_uuid: company,
        requestStatus: { $in: OPEN },
        isDnc: false,
        $or: [{ reservedTo: null }, { reservationExpiresAt: null }, { reservationExpiresAt: { $lte: now } }, { reservedTo: who.user_uuid }],
      },
      {
        $set: {
          assignedTo: who.user_uuid,
          reservedTo: who.user_uuid,
          reservedAt: now,
          reservationExpiresAt: until,
          dialerHeldReason: null,
          /* A lead due later would be released by the next hand-out poll. */
          ...(row.startExecutionDate && new Date(row.startExecutionDate).getTime() > now.getTime() ? { startExecutionDate: now } : {}),
        },
      },
    );
    if (!res || !Number(res.matchedCount ?? res.n ?? 0)) throw new Refusal(409, 'Another agent took this contact a moment ago.', 'HELD_BY_OTHER');
    const fresh = await T.Lead.findOne({ _id: row._id }).lean();
    let contactDetails = [];
    try {
      const Contact = T.db.models.contact;
      const contactCollection = Contact && Contact.collection && Contact.collection.name ? Contact.collection.name : 'contacts';
      contactDetails = await T.Lead.aggregate([
        { $match: { _id: row._id } },
        {
          $lookup: {
            from: contactCollection,
            localField: 'contactId',
            foreignField: '_id',
            as: 'contacts',
            pipeline: [{ $project: { _id: 0, companyId: 0, siteId: 0, deletedAt: 0, meta: 0, groupMeta: 0, __v: 0 } }],
          },
        },
      ]);
    } catch (error) {
      warnThrottled('call-now: contact details not read:', error && error.message);
    }
    log(`lead/call-now: lead ${String(row._id)} held for ${who.user_uuid}`);
    const out = { ...(fresh || row), campaignNumberUuid: String(row._id) };
    return {
      limit: 1,
      currentPage: 1,
      total: 1,
      totalPages: 1,
      campaignStatus: clean(campaign.campaignStatus) || null,
      rows: [out],
      contactDetails,
      reservationExpiresAt: until instanceof Date ? until.toISOString() : until,
    };
  });

  route('lead/campaign-state', async (body, user) => {
    const company = clean(user.company_uuid);
    const contactIds = readIds(body.contactIds, 'contactIds');
    if (!contactIds.length) throw new Refusal(422, 'Send contactIds.');
    const M = await main();
    const T = await tenant(user);
    const supervisor = isSupervisor(user);
    const filter = { company_uuid: company, contactId: { $in: contactIds.map(oid) } };
    let campaigns;
    if (body.campaignId !== undefined && body.campaignId !== null && clean(body.campaignId) !== '') {
      const c = await loadCampaign(M, body.campaignId, company);
      if (!supervisor && !onTeam(c, clean(user.user_uuid))) throw new Refusal(403, "You're not on this campaign's team.");
      filter.campaignId = c._id;
      campaigns = new Map([[String(c._id), c]]);
    } else if (!supervisor) {
      const mine = await M.Campaign.find({ company_uuid: company, 'members.user_uuid': clean(user.user_uuid) }, CAMPAIGN_FIELDS).lean();
      campaigns = new Map((mine || []).map((c) => [String(c._id), c]));
      if (!campaigns.size) return { states: {}, campaigns: [] };
      filter.campaignId = { $in: Array.from(campaigns.values()).map((c) => c._id) };
    }
    const rows = await T.Lead.find(filter, {
      contactId: 1, campaignId: 1, contactNumber: 1, requestStatus: 1, totalCallAttempts: 1, remainingCallAttempts: 1, disposition: 1, systemDisposition: 1,
      ownerExtension: 1, startExecutionDate: 1, isDnc: 1, reservedTo: 1, reservationExpiresAt: 1, callEndTime: 1, updatedAt: 1, dialerHeldReason: 1,
    }).limit(MAX_ROWS).lean();
    if (!campaigns) campaigns = await campaignsById(M, rows.map((r) => r.campaignId), company);
    const now = new Date();
    const groups = new Map();
    rows.forEach((r) => {
      const key = String(r.contactId) + '|' + String(r.campaignId);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    });
    const states = {};
    for (const [key, list] of groups) {
      const [contactId, campaignId] = key.split('|');
      const c = campaigns.get(campaignId);
      if (!c) continue;
      const r = pickRow(list);
      const owner = clean(r.ownerExtension);
      const ownerMember = owner ? (c.members || []).find((m) => clean(m && m.extension) === owner) : null;
      const status = clean(r.requestStatus);
      const held = heldByOther(r, '', now);
      (states[contactId] = states[contactId] || []).push({
        campaignId,
        campaignName: clean(c.name) || null,
        campaignNumberId: String(r._id),
        phone: clean(r.contactNumber) || null,
        numbers: list.length,
        requestStatus: status || null,
        attemptsMade: Number(r.totalCallAttempts) || 0,
        attemptsLeft: Number(r.remainingCallAttempts) || 0,
        maxAttempts: Math.max(1, Math.floor(Number(c.dialerSetting && c.dialerSetting.max_attempt_per_record)) || DEFAULT_MAX_ATTEMPTS),
        lastOutcome: lastOutcomeOf(r),
        lastCallAt: r.callEndTime ? new Date(r.callEndTime).toISOString() : null,
        owner: owner ? { extension: owner, name: ownerMember ? personName(ownerMember) : 'Extension ' + owner, user_uuid: ownerMember ? clean(ownerMember.user_uuid) || null : null } : null,
        nextDueAt: OPEN.includes(status) ? (r.startExecutionDate ? new Date(r.startExecutionDate).toISOString() : 'now') : null,
        heldReason: clean(r.dialerHeldReason) || null,
        isDnc: r.isDnc === true,
        onScreenWith: held ? clean(r.reservedTo) : null,
      });
    }
    const usedIds = new Set(Object.values(states).flat().map((s) => s.campaignId));
    return {
      states,
      campaigns: Array.from(campaigns.values())
        .filter((c) => usedIds.has(String(c._id)))
        .map((c) => ({ id: String(c._id), name: clean(c.name) || null, dialMethod: clean(c.dialMethod) || null, campaignStatus: clean(c.campaignStatus) || null })),
    };
  });

  /* ── import history ── */

  route('import/list', async (body, user) => {
    const company = clean(user.company_uuid);
    const page = Math.max(1, Math.floor(Number(body.page)) || 1);
    const limit = Math.min(100, Math.max(1, Math.floor(Number(body.limit)) || 25));
    const match = { company_uuid: company };
    if (['contacts', 'campaign-leads'].includes(clean(body.source))) match.source = clean(body.source);
    const coll = nativeCollection(await deps.getMainDB(), IMPORTS);
    const [rows, total] = await Promise.all([
      coll.find(match, { projection: { company_uuid: 0, marker: 0 } }).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
      coll.countDocuments(match),
    ]);
    return {
      rows: (rows || []).map((r) => ({ ...r, id: String(r._id) })),
      total,
      page,
      limit,
      totalPages: total > 0 ? Math.ceil(total / limit) : 0,
    };
  });

  /* ── do-not-call ── */

  route('dnc/prevented-today', async (body, user) => {
    const company = clean(user.company_uuid);
    const timezone = validZone(body.timezone);
    const since = startOfDayIn(timezone, new Date());
    const coll = nativeCollection(await deps.getMainDB(), SKIPS);
    const count = await coll.countDocuments({ company_uuid: company, reason: 'dnc', at: { $gte: since } });
    return { count, since: since.toISOString(), timezone, counting: 'leads the dialler or Preview held back because the number is on a do-not-call list (each lead once per campaign day)' };
  });

  return router;
};

module.exports = {
  MARK,
  POLICY,
  OPEN,
  FINAL,
  noteSkip,
  noteConsentHeld,
  complianceSkips,
  logLeadImport,
  logContactImport,
  register,
  flush,
  _reset,
  _internals: { dayIn, startOfDayIn, fileNameOf, phoneVariants, countDncNumbers, normalizeMember, pickRow, parseAt, roleColumnOf, REASONS },
};
