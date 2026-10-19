'use strict';
/* MCM_CAMPAIGN_RULES_V1 (19 Oct 2026) - outcome rules, do-not-call details,
 * a secured registry sync and template scope, for campaign-api.
 *
 * Required by the bundle (see patch_bundle.py), which passes in its own Auth,
 * Validator, mongoose, database handles and DncRepository. Nothing here runs
 * unless the bundle calls it.
 *
 * 1. OUTCOME RULES. A disposition (outcome) carries
 *      outcome: { endsLead, stopNumber, addsToDnc, schedulesCallback,
 *                 retryAfter: { period, unit: MIN|HOUR|DAY } | null,
 *                 rightParty, noteRequired, countsAs: SUCCESS|NEUTRAL|FAILURE }
 *    The outcome editor's own names (outcome.retryAfter.unit min|hr|day, flat
 *    retryPeriod / retryUnit) are accepted and normalised. When an agent saves
 *    a call with that outcome (notes-disposition/save):
 *      noteRequired    refused (422) before anything is saved when the note is empty
 *      endsLead        every open row of that person in the campaign -> COMPLETED
 *      stopNumber      this row (this number) -> COMPLETED
 *                      (both skipped when a callback is booked in the same request)
 *      addsToDnc       DncRepository.addNumberToDnc (origin outcome, reason = name)
 *      retryAfter      startExecutionDate = now + period; an answered (COMPLETED)
 *                      lead is put back to SCHEDULED so the retry can happen
 *      rightParty / countsAs  kept on the call note for reports
 *    The extra actions never fail the save: a failure is logged and the save stands.
 *
 * 2. DO-NOT-CALL DETAILS. reason, origin (manual|agent|upload|registry|sms|outcome),
 *    expiresAt, createdByName on every new entry; an expired entry stops
 *    blocking (activeDncFilter, plus a sweep that clears the lead / contact
 *    flags once an entry lapses); every removal is logged (dnc_removal_log).
 *    Routes: dnc/removal-log/list, dnc/stats.
 *
 * 3. REGISTRY SYNC. dnc/sync-ftc behind Auth and an owner / supervisor role,
 *    the last 7 days when no window is sent, every run in dnc_sync_log.
 *    US numbers only (+1), as before.
 */

const MARK = 'MCM_CAMPAIGN_RULES_V1';
const ORIGINS = ['manual', 'agent', 'upload', 'registry', 'sms', 'outcome'];
const ROUTE_ORIGINS = ['manual', 'agent'];
const COUNTS = ['SUCCESS', 'NEUTRAL', 'FAILURE'];
const UNIT_MS = { MIN: 60 * 1000, HOUR: 60 * 60 * 1000, DAY: 24 * 60 * 60 * 1000 };
const UNIT_WORDS = {
  min: 'MIN', mins: 'MIN', minute: 'MIN', minutes: 'MIN', m: 'MIN',
  hr: 'HOUR', hrs: 'HOUR', hour: 'HOUR', hours: 'HOUR', h: 'HOUR',
  day: 'DAY', days: 'DAY', d: 'DAY',
};
const MAX_PERIOD = 10000;
/* Statuses after which a lead is never offered again (the pickers only take
   SCHEDULED / CALLBACK_SCHEDULED; validate-assignment treats these as final). */
const FINAL = ['COMPLETED', 'ATTEMPT_LIMIT_EXHAUSTED', 'CANCELLED'];
const FTC_CREATED_BY = 'system-ftc-sync';
const REMOVAL_LOG = 'dnc_removal_log';
const SYNC_LOG = 'dnc_sync_log';
const SYNC_DAYS = 7;
const SYNC_STALE_MS = 30 * 60 * 1000;
const SWEEP_EVERY_MS = 10 * 60 * 1000;
const FLAT = ['endsLead', 'stopNumber', 'addsToDnc', 'schedulesCallback', 'retryAfter', 'retryPeriod', 'retryUnit', 'rightParty', 'noteRequired', 'countsAs'];

const clean = (v) => (v === null || v === undefined ? '' : String(v).trim());
const lc = (v) => clean(v).toLowerCase();
const truthy = (v) => v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
const isOid = (v) => /^[a-f0-9]{24}$/i.test(clean(v));
const phoneKey = (p) => {
  const digits = clean(p).replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
};
const log = (...args) => console.log('[' + MARK + ']', ...args);
const warn = (...args) => console.error('[' + MARK + ']', ...args);

class RuleError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const displayName = (u) =>
  [clean(u && u.first_name), clean(u && u.last_name)].filter(Boolean).join(' ') ||
  clean(u && u.username) ||
  clean(u && u.email) ||
  (clean(u && u.extension) ? 'Extension ' + clean(u.extension) : null);

const normUnit = (u) => UNIT_WORDS[lc(u)] || (UNIT_MS[clean(u).toUpperCase()] ? clean(u).toUpperCase() : null);

/* ── 1. outcome rules ───────────────────────────────────────────────────── */

const hasOutcomeInput = (body) =>
  Boolean(body) && ((body.outcome !== undefined && body.outcome !== null && typeof body.outcome === 'object') || FLAT.some((k) => body[k] !== undefined));

/** The request's outcome as stored, or undefined when the request says nothing about it. */
const normalizeOutcome = (body) => {
  if (!hasOutcomeInput(body)) return undefined;
  const o = body.outcome && typeof body.outcome === 'object' ? body.outcome : {};
  const pick = (k) => (o[k] !== undefined ? o[k] : body[k]);
  const ra = pick('retryAfter');
  const hasRa = ra && typeof ra === 'object';
  const period = Math.floor(Number(hasRa ? ra.period : pick('retryPeriod')));
  const unit = normUnit(hasRa ? ra.unit : pick('retryUnit')) || 'HOUR';
  const counts = clean(pick('countsAs')).toUpperCase();
  return {
    endsLead: truthy(pick('endsLead')),
    stopNumber: truthy(pick('stopNumber')),
    addsToDnc: truthy(pick('addsToDnc')),
    schedulesCallback: truthy(pick('schedulesCallback')),
    retryAfter: Number.isFinite(period) && period > 0 ? { period: Math.min(period, MAX_PERIOD), unit } : null,
    rightParty: truthy(pick('rightParty')),
    noteRequired: truthy(pick('noteRequired')),
    countsAs: COUNTS.includes(counts) ? counts : 'NEUTRAL',
  };
};

/** disposition/upsert: what goes into $set (nothing when the request names no outcome). */
const dispositionSetFields = (requestData) => {
  const o = normalizeOutcome(requestData);
  return o === undefined ? {} : { outcome: o };
};
/** disposition/upsert, new outcome: the same, nothing when not sent. */
const dispositionCreateFields = dispositionSetFields;

const extendDispositionValidation = (schema, Joi) => {
  const flag = Joi.boolean().allow(null);
  const unit = Joi.string().trim().insensitive().valid(...Object.keys(UNIT_WORDS), 'MIN', 'HOUR', 'DAY').allow(null, '');
  const fields = {
    endsLead: flag,
    stopNumber: flag,
    addsToDnc: flag,
    schedulesCallback: flag,
    retryAfter: Joi.object({
      period: Joi.number().integer().min(1).max(MAX_PERIOD).required(),
      unit: unit.required(),
    }).allow(null),
    retryPeriod: Joi.alternatives().try(Joi.number().integer().min(0).max(MAX_PERIOD), Joi.string().trim().pattern(/^\d{0,5}$/).allow('')).allow(null),
    retryUnit: unit,
    rightParty: flag,
    noteRequired: flag,
    countsAs: Joi.string().trim().insensitive().valid(...COUNTS).allow(null, ''),
  };
  return schema.keys({
    disposition: Joi.object({
      name: Joi.string().required().trim().messages({ 'any.required': 'Disposition name is required' }),
      description: Joi.string().allow(null, ''),
      /* Two-level outcomes: the outcome this one belongs to (empty = top level). */
      parent: Joi.string().trim().max(64).allow(null, ''),
    }).required(),
    outcome: Joi.object(fields).allow(null),
    ...fields,
  });
};

const companyScope = (userData) => ({
  $or: [{ company_uuid: String(userData && userData.company_uuid) }, { company_uuid: null }],
});

/** The outcome definition the agent picked (by its _id, else by its name). */
const findOutcome = async (requestData, userData, tenantDB) => {
  const d = requestData && requestData.disposition;
  if (!d || typeof d !== 'object') return null;
  const Model = tenantDB && tenantDB.models && tenantDB.models.Disposition;
  if (!Model) return null;
  const scope = companyScope(userData);
  let doc = null;
  if (isOid(d._id)) doc = await Model.findOne({ _id: clean(d._id), ...scope }).lean();
  const name = clean(d.disposition);
  if (!doc && name) doc = await Model.findOne({ 'disposition.name': name, ...scope }).lean();
  /* A sub-outcome is shown (and sent) as "Parent › Child". */
  if (!doc && name.includes('›')) {
    const child = clean(name.split('›').pop());
    if (child) doc = await Model.findOne({ 'disposition.name': child, ...scope }).lean();
  }
  if (!doc) return null;
  const stored = doc.outcome && typeof doc.outcome === 'object' ? normalizeOutcome({ outcome: doc.outcome }) : null;
  return { id: String(doc._id), name: clean(doc.disposition && doc.disposition.name) || name, outcome: stored };
};

/**
 * notes-disposition/save, before anything is written. Returns the context the
 * later hooks use. Throws (422) only for "a note is required"; a failed lookup
 * just means no rules for this save.
 */
const beforeNoteSave = async (requestData, userData, ctx = {}) => {
  let rule = null;
  try {
    rule = await findOutcome(requestData, userData, ctx.tenantDB);
  } catch (error) {
    warn('outcome lookup failed - saved without outcome rules:', error && error.message);
    return null;
  }
  if (!rule || !rule.outcome) return null;
  if (rule.outcome.noteRequired && !ctx.hasValidNote) {
    throw new RuleError(422, 'A note is required for this outcome');
  }
  return { rule };
};

/** The outcome's report fields, on the call note. */
const noteFields = (ctx, update) => {
  if (!ctx || !ctx.rule || !ctx.rule.outcome || !update) return update;
  const o = ctx.rule.outcome;
  update.outcomeRule = { id: ctx.rule.id, name: ctx.rule.name, ...o };
  update.countsAs = o.countsAs;
  update.rightParty = o.rightParty;
  return update;
};

/**
 * notes-disposition/save, after the existing save succeeded: act on the
 * outcome. Never throws.
 */
const afterNoteSave = async (ctx, requestData, userData, deps = {}) => {
  if (!ctx || !ctx.rule || !ctx.rule.outcome) return [];
  const o = ctx.rule.outcome;
  const name = ctx.rule.name;
  const applied = [];
  const company = String(userData && userData.company_uuid);
  const booked = Boolean(requestData && requestData.callbackScheduledDate) || o.schedulesCallback;
  const Leads = deps.tenantDB && deps.tenantDB.models && deps.tenantDB.models.campaign_number;
  let lead = null;
  try {
    const id = clean(requestData && requestData.campaignNumberId);
    if (Leads && isOid(id)) lead = await Leads.findOne({ _id: id, company_uuid: company }).lean();
  } catch (error) {
    warn('reading the lead failed:', error && error.message);
  }

  if (lead && (o.endsLead || o.stopNumber) && !booked) {
    try {
      /* endsLead: the person (every row of theirs in this campaign);
         stopNumber: this number only. One number = the same thing. */
      const filter = o.endsLead && lead.contactId
        ? { campaignId: lead.campaignId, contactId: lead.contactId, company_uuid: company }
        : { _id: lead._id };
      filter.requestStatus = { $nin: FINAL };
      const res = await Leads.updateMany(filter, {
        $set: {
          requestStatus: 'COMPLETED',
          reservedTo: null,
          reservedAt: null,
          reservationExpiresAt: null,
          endedByOutcome: { id: ctx.rule.id, name, at: new Date(), by: clean(userData && userData.user_uuid) || null },
        },
      }, { strict: false });
      applied.push(o.endsLead ? 'ended-lead' : 'stopped-number');
      log(`outcome "${name}": ${o.endsLead ? 'lead finished' : 'number stopped'} (${(res && (res.modifiedCount ?? res.nModified)) || 0} row(s)) - campaign_number ${lead._id}`);
    } catch (error) {
      warn(`outcome "${name}": could not finish the lead:`, error && error.message);
    }
  } else if (lead && o.retryAfter && !booked) {
    try {
      const status = clean(lead.requestStatus).toUpperCase();
      if (status === 'SCHEDULED' || status === 'COMPLETED') {
        const at = new Date(Date.now() + o.retryAfter.period * UNIT_MS[o.retryAfter.unit]);
        await Leads.updateOne({ _id: lead._id, requestStatus: lead.requestStatus }, {
          $set: { requestStatus: 'SCHEDULED', startExecutionDate: at, reservedTo: null, reservedAt: null, reservationExpiresAt: null },
          /* an unanswered retry needs an attempt left, or it is neither retried nor closed */
          $max: { remainingCallAttempts: 1 },
        });
        applied.push('retry');
        log(`outcome "${name}": retry at ${at.toISOString()} - campaign_number ${lead._id}`);
      } else {
        log(`outcome "${name}": retry not set - the lead is ${status || 'without a status'}`);
      }
    } catch (error) {
      warn(`outcome "${name}": could not set the retry:`, error && error.message);
    }
  }

  if (o.addsToDnc) {
    const phone = clean(requestData && requestData.contactPhone) || clean(lead && lead.contactNumber);
    if (phone && deps.DncRepository) {
      try {
        const repo = typeof deps.DncRepository === 'function' && !deps.DncRepository.addNumberToDnc ? deps.DncRepository() : deps.DncRepository;
        const who = clean(requestData && requestData.contactName) || clean(lead && lead.contactName) || phone;
        await repo.addNumberToDnc({ name: who, phone, origin: 'outcome', reason: name }, userData);
        applied.push('dnc');
        log(`outcome "${name}": ${phone} added to do-not-call`);
      } catch (error) {
        if (error && error.status === 409) applied.push('dnc-already');
        else warn(`outcome "${name}": could not add ${phone} to do-not-call:`, error && error.message);
      }
    }
  }
  return applied;
};

/* ── 2. do-not-call details ─────────────────────────────────────────────── */

/** An entry blocks while it has no expiry or its expiry is still ahead. */
const activeDncFilter = (now = new Date()) => ({ $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] });

const extendDncValidation = (ex, Joi) => {
  const reason = Joi.string().trim().max(500).allow(null, '');
  const expires = Joi.date().iso().allow(null, '').messages({ 'date.base': 'The expiry date is not a valid date.', 'date.format': 'The expiry date is not a valid date.' });
  ex.addNumberToDncValidation = ex.addNumberToDncValidation.keys({
    reason,
    origin: Joi.string().trim().insensitive().valid(...ROUTE_ORIGINS).messages({ 'any.only': 'origin must be manual or agent' }),
    expiresAt: expires,
    expires_at: expires,
  });
  ex.dncListValidation = ex.dncListValidation.keys({
    origin: Joi.string().trim().insensitive().valid(...ORIGINS).allow(null, ''),
    expiringWithinDays: Joi.number().integer().min(1).max(3650).allow(null),
  });
  ex.removeDncValidation = ex.removeDncValidation.keys({ reason });
  ex.syncFtcDncValidation = Joi.object({
    createdDateFrom: Joi.string().trim().allow(null, ''),
    createdDateTo: Joi.string().trim().allow(null, ''),
    background: Joi.boolean(),
    userDetail: Joi.object().unknown(true),
  });
  return ex;
};

/** dnc/add (and the outcome rule): the new entry's details. Throws 422 on a bad expiry. */
const dncAddFields = (request = {}, userData = {}) => {
  const origin = ORIGINS.includes(lc(request.origin)) ? lc(request.origin) : 'manual';
  const raw = request.expiresAt !== undefined && request.expiresAt !== null && request.expiresAt !== '' ? request.expiresAt : request.expires_at;
  const out = { origin, createdByName: displayName(userData) };
  const reason = clean(request.reason).slice(0, 500);
  if (reason) out.reason = reason;
  if (raw !== undefined && raw !== null && raw !== '') {
    const at = new Date(raw);
    if (Number.isNaN(at.getTime())) throw new RuleError(422, 'The expiry date is not a valid date.');
    if (at.getTime() <= Date.now()) throw new RuleError(422, 'The expiry date must be in the future.');
    out.expiresAt = at;
    /* the sweep needs the tenant to clear the lead / contact flags when it lapses */
    out.expiryTenant = clean(userData.connectionTenant) || null;
  }
  return out;
};

/** The upload processor's new entries. */
const dncUploadFields = (userData = {}) => ({ origin: 'upload', createdByName: displayName(userData) });

const nativeCollection = (conn, name) => {
  if (!conn) throw new Error('no database connection');
  if (conn.db && typeof conn.db.collection === 'function') return conn.db.collection(name);
  return conn.collection(name);
};
const plain = (row) => (row && typeof row.toObject === 'function' ? row.toObject() : row || {});

/** Written before a do-not-call entry is deleted. A failure stops the removal. */
const logRemoval = async (DncNumberModel, row, request = {}, userData = {}, systemReason = null) => {
  const r = plain(row);
  const doc = {
    company_uuid: r.company_uuid === undefined ? null : r.company_uuid,
    phone: r.phone || null,
    name: r.name || null,
    dncId: r._id ? String(r._id) : null,
    removedById: clean(userData.user_uuid) || null,
    removedByName: systemReason ? 'System' : displayName(userData),
    reason: systemReason || clean(request.reason).slice(0, 500) || null,
    removedAt: new Date(),
    entry: {
      origin: r.origin || null,
      reason: r.reason || null,
      createdById: r.createdById || null,
      createdByName: r.createdByName || null,
      createdAt: r.createdAt || null,
      expiresAt: r.expiresAt || null,
    },
  };
  await nativeCollection(DncNumberModel.db, REMOVAL_LOG).insertOne(doc);
  return doc;
};

/** dnc/add: this company's lapsed entries for the number make way for the new one. */
const purgeExpired = async (DncNumberModel, digits, companyUuid) => {
  const key = clean(digits).replace(/\D/g, '');
  if (!companyUuid || !key) return 0;
  const rows = await DncNumberModel.find({
    company_uuid: String(companyUuid),
    phone: { $regex: new RegExp(`${key}$`) },
    expiresAt: { $lte: new Date() },
  }).lean();
  for (const row of rows) {
    await logRemoval(DncNumberModel, row, {}, {}, 'Expired; the number was added again');
    await DncNumberModel.deleteOne({ _id: row._id });
  }
  return rows.length;
};

const dncListFilters = (requestData = {}, matchStage) => {
  const origin = lc(requestData.origin);
  if (ORIGINS.includes(origin)) matchStage.$and.push({ origin });
  const days = Number(requestData.expiringWithinDays);
  if (Number.isInteger(days) && days > 0) {
    const now = new Date();
    matchStage.$and.push({ expiresAt: { $gt: now, $lte: new Date(now.getTime() + days * UNIT_MS.DAY) } });
  }
  return matchStage;
};

/* ── routes ─────────────────────────────────────────────────────────────── */

const ymd = (d) => d.toISOString().slice(0, 10);
const defaultWindow = (now = new Date()) => ({
  createdDateFrom: `${ymd(new Date(now.getTime() - SYNC_DAYS * UNIT_MS.DAY))} 00:00:00`,
  createdDateTo: `${ymd(now)} 23:59:59`,
});

const roleColumnOf = (role) => {
  const key = clean(role).toUpperCase().replace(/_/g, '-');
  if (key === 'ADMIN' || key === 'SUPER-ADMIN') return 'ADMIN';
  if (key === 'MANAGER' || key === 'SUB-ADMIN') return 'SUPERVISOR';
  return 'AGENT';
};

let sweepStarted = false;

const sweepExpired = async (deps) => {
  const mainDB = await deps.getMainDB();
  const M = mainDB.models.dnc_number;
  const repo = typeof deps.DncRepository === 'function' && !deps.DncRepository.syncCampaignNumberDncStatus ? deps.DncRepository() : deps.DncRepository;
  const rows = await M.find({ expiresAt: { $lte: new Date() }, expiryCleared: { $ne: true }, company_uuid: { $ne: null } }).limit(200).lean();
  let cleared = 0;
  for (const r of rows) {
    try {
      const key = phoneKey(r.phone);
      const still = key
        ? await M.findOne({
          _id: { $ne: r._id },
          phone: { $regex: new RegExp(`${key}$`) },
          $or: [{ company_uuid: r.company_uuid }, { company_uuid: null }],
          $and: [activeDncFilter()],
        }).lean()
        : null;
      if (key && !still && r.expiryTenant) {
        const user = { company_uuid: r.company_uuid, connectionTenant: r.expiryTenant };
        await repo.syncCampaignNumberDncStatus(key, false, user);
        const tenant = await deps.getTenantDB(user);
        const Contact = tenant && tenant.models && tenant.models.contact;
        if (Contact) {
          await Contact.updateOne(
            { companyId: String(r.company_uuid), 'contact.phone': { $regex: new RegExp(`${key}$`) }, 'flags.is_dnc': true },
            { $set: { 'flags.is_dnc': false } },
          );
        }
      }
      await M.updateOne({ _id: r._id }, { $set: { expiryCleared: true } });
      cleared += 1;
    } catch (error) {
      warn('expiry sweep: entry', String(r._id), 'not cleared:', error && error.message);
    }
  }
  if (cleared) log(`expiry sweep: ${cleared} lapsed do-not-call entr${cleared === 1 ? 'y' : 'ies'} no longer block`);
  return cleared;
};

const register = (router, path, deps) => {
  const { Auth, Validator, schemas } = deps;
  const roleColumn = deps.roleColumn || roleColumnOf;
  const repo = () => (typeof deps.DncRepository === 'function' && !deps.DncRepository.syncFtcDnc ? deps.DncRepository() : deps.DncRepository);
  const dncModel = async () => (await deps.getMainDB()).models.dnc_number;

  const ok = (res, status, message, result) => res.status(status).send({ success: true, data: { message, result } });
  const fail = (res, error) => {
    const status = (error && Number(error.status)) || 422;
    if (!(error instanceof RuleError)) warn(error && error.message);
    return res.status(status).json({ success: false, error: { message: (error && error.message) || 'Something went wrong.' } });
  };
  const supervisorOnly = (req, res, next) => {
    if (roleColumn(req.user && req.user.role) === 'AGENT') {
      return res.status(403).json({ success: false, error: { message: 'Only owners and supervisors can sync the national registry.' } });
    }
    return next();
  };
  const validate = schemas && schemas.syncFtcDncValidation && Validator ? [Validator(schemas.syncFtcDncValidation, 'body')] : [];

  /* dnc/sync-ftc: was open to anyone who could reach the service. */
  router.post(`${path}dnc/sync-ftc`, Auth, supervisorOnly, ...validate, async (req, res) => {
    try {
      const body = req.body || {};
      let from = clean(body.createdDateFrom);
      let to = clean(body.createdDateTo);
      if (!from !== !to) throw new RuleError(422, 'Send both createdDateFrom and createdDateTo, or neither (the last 7 days).');
      if (!from) ({ createdDateFrom: from, createdDateTo: to } = defaultWindow());
      const mainDB = await deps.getMainDB();
      const runs = nativeCollection(mainDB, SYNC_LOG);
      const running = await runs.findOne({ status: 'running', startedAt: { $gt: new Date(Date.now() - SYNC_STALE_MS) } });
      if (running) throw new RuleError(409, 'A registry sync is already running.');
      const user = req.user || {};
      const run = {
        startedAt: new Date(),
        finishedAt: null,
        added: null,
        error: null,
        status: 'running',
        window: { from, to },
        by: { user_uuid: clean(user.user_uuid) || null, name: displayName(user), company_uuid: clean(user.company_uuid) || null },
      };
      const ins = await runs.insertOne(run);
      const runId = ins && ins.insertedId ? ins.insertedId : run._id;
      const work = Promise.resolve()
        .then(() => repo().syncFtcDnc({ createdDateFrom: from, createdDateTo: to }))
        .then(async (result) => {
          await runs.updateOne({ _id: runId }, { $set: { status: 'done', finishedAt: new Date(), added: Number(result && result.insertedPhones) || 0, result } });
          log(`registry sync ${from} - ${to}: ${Number(result && result.insertedPhones) || 0} new number(s)`);
          return result;
        }, async (error) => {
          await runs.updateOne({ _id: runId }, { $set: { status: 'failed', finishedAt: new Date(), error: (error && error.message) || 'failed' } }).catch(() => {});
          throw error;
        });
      /* In the background unless background:false is sent: a week of complaints
         can take longer than the gateway's 30 s, and a timed-out call counts
         against its circuit breaker for every campaign request. The run's
         result lands in dnc_sync_log (dnc/stats -> lastRegistrySync). */
      if (body.background !== false) {
        work.catch((error) => warn('registry sync failed:', error && error.message));
        return ok(res, 200, 'Registry sync started', { runId: String(runId), status: 'running', window: { from, to } });
      }
      const result = await work;
      return ok(res, 200, 'FTC DNC sync completed successfully', result);
    } catch (error) {
      return fail(res, error);
    }
  });

  router.post(`${path}dnc/removal-log/list`, Auth, async (req, res) => {
    try {
      const body = req.body || {};
      const page = Math.max(1, Math.floor(Number(body.page)) || 1);
      const limit = Math.min(200, Math.max(1, Math.floor(Number(body.limit)) || 25));
      const match = { company_uuid: String(req.user.company_uuid) };
      const digits = clean(body.search).replace(/\D/g, '');
      if (digits) match.phone = { $regex: new RegExp(`${digits.split('').join('\\D*')}`) };
      const coll = nativeCollection(await deps.getMainDB(), REMOVAL_LOG);
      const [rows, total] = await Promise.all([
        coll.find(match, { projection: { company_uuid: 0 } }).sort({ removedAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
        coll.countDocuments(match),
      ]);
      return ok(res, 200, 'DNC removal log', { rows, total, page, limit, totalPages: total > 0 ? Math.ceil(total / limit) : 0 });
    } catch (error) {
      return fail(res, error);
    }
  });

  router.post(`${path}dnc/stats`, Auth, async (req, res) => {
    try {
      const company = String(req.user.company_uuid);
      const M = await dncModel();
      const now = new Date();
      const weekAgo = new Date(now.getTime() - 7 * UNIT_MS.DAY);
      const in30 = new Date(now.getTime() + 30 * UNIT_MS.DAY);
      const [total, active, addedThisWeek, addedThisWeekByAgents, expiringIn30Days, last] = await Promise.all([
        M.countDocuments({ company_uuid: company }),
        M.countDocuments({ company_uuid: company, $and: [activeDncFilter(now)] }),
        M.countDocuments({ company_uuid: company, createdAt: { $gte: weekAgo } }),
        M.countDocuments({ company_uuid: company, createdAt: { $gte: weekAgo }, origin: 'agent' }),
        M.countDocuments({ company_uuid: company, expiresAt: { $gt: now, $lte: in30 } }),
        nativeCollection(await deps.getMainDB(), SYNC_LOG).find({}).sort({ startedAt: -1 }).limit(1).toArray(),
      ]);
      const run = last && last[0];
      /* The registry is shared by every company: who ran it is only shown to their own company. */
      const lastRegistrySync = run
        ? {
          startedAt: run.startedAt || null,
          finishedAt: run.finishedAt || null,
          status: run.status || null,
          added: run.added === undefined ? null : run.added,
          error: run.error || null,
          by: run.by && String(run.by.company_uuid) === company ? run.by.name || null : null,
        }
        : null;
      return ok(res, 200, 'DNC stats', { total, active, addedThisWeek, addedThisWeekByAgents, expiringIn30Days, lastRegistrySync });
    } catch (error) {
      return fail(res, error);
    }
  });

  if (deps.sweep !== false && !sweepStarted) {
    sweepStarted = true;
    const tick = () => sweepExpired(deps).catch((error) => warn('expiry sweep failed:', error && error.message));
    const first = setTimeout(tick, 60 * 1000);
    const every = setInterval(tick, SWEEP_EVERY_MS);
    if (first.unref) first.unref();
    if (every.unref) every.unref();
  }
  return router;
};

module.exports = {
  MARK,
  ORIGINS,
  FINAL,
  RuleError,
  normalizeOutcome,
  dispositionSetFields,
  dispositionCreateFields,
  extendDispositionValidation,
  findOutcome,
  beforeNoteSave,
  noteFields,
  afterNoteSave,
  activeDncFilter,
  extendDncValidation,
  dncAddFields,
  dncUploadFields,
  logRemoval,
  purgeExpired,
  dncListFilters,
  defaultWindow,
  sweepExpired,
  register,
  _roleColumnOf: roleColumnOf,
  _FTC_CREATED_BY: FTC_CREATED_BY,
};
