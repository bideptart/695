/* MCM_SCRIPT_ANSWERS_REPORT_V1 (13 Oct 2026) - read back the script answers
 * agents saved, for the Call scripts › Answers report and the Leads person
 * drawer.
 *
 *   POST /api/v1/campaign/call-script/answers
 *   { scriptId?, campaignNumberIds?, contactIds?, contactPhones?, serviceIds?,
 *     from?, to?, max_rows? }    at least one of the first four
 *
 * (`max_rows`, not `limit`: the website clamps any `limit` to a page of 200.)
 *
 * Reads call_notes_with_disposition in the caller's tenant database - the
 * row MCM_SCRIPT_ANSWERS_V1 writes `script_answers` and `scriptId` onto at
 * wrap-up - scoped to the caller's company. Owner and supervisor roles
 * (ADMIN, SUPER-ADMIN, MANAGER, SUB-ADMIN) read the company's calls; everyone
 * else only calls they saved themselves (disposition.uuid = their user uuid).
 * Read only: nothing is written.
 *
 * Answer: { reach: company|own, rows: [...newest first], total, truncated,
 * max_rows, from, to }. Each row is one call: when, who was called, which
 * campaign (or the campaign's queue), which agent, the outcome, the script and
 * every answer. The tallies are made by the page from these rows, with the
 * script's own questions at hand. */
'use strict';

const MARK = 'MCM_SCRIPT_ANSWERS_REPORT_V1';
const MAX_ROWS = 2000;
const DEFAULT_ROWS = 500;
const HEX = /^[0-9a-fA-F]{24}$/;
const ALLOWED = ['scriptId', 'campaignNumberIds', 'contactIds', 'contactPhones', 'serviceIds', 'from', 'to', 'max_rows', 'userDetail'];

class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const clean = (v) => String(v == null ? '' : v).trim();

/* The role string is the gate on this platform (see workdayPermissions). */
const reachOf = (role) => {
  const key = clean(role).toUpperCase().replace(/_/g, '-');
  return ['ADMIN', 'SUPER-ADMIN', 'MANAGER', 'SUB-ADMIN'].includes(key) ? 'company' : 'own';
};

const idList = (value, name, max) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Refusal(422, `${name} must be a list.`);
  if (value.length > max) throw new Refusal(422, `${name} may hold at most ${max} ids.`);
  const out = value.map(clean).filter(Boolean);
  if (out.some((v) => !HEX.test(v))) throw new Refusal(422, `${name} holds an id that is not an id.`);
  return [...new Set(out)];
};

const textList = (value, name, max, len) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Refusal(422, `${name} must be a list.`);
  if (value.length > max) throw new Refusal(422, `${name} may hold at most ${max} values.`);
  const out = value.map(clean).filter(Boolean);
  if (out.some((v) => v.length > len)) throw new Refusal(422, `${name} holds a value that is too long.`);
  return [...new Set(out)];
};

const dateOf = (value, name) => {
  if (value === undefined || value === null || value === '') return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new Refusal(422, `${name} is not a date.`);
  return d;
};

/* A number as calls store it ("+16015550123") and the forms a person's
   record may hold it in: as typed, +digits, digits. */
const phoneForms = (phones) => {
  const out = new Set();
  phones.forEach((p) => {
    out.add(p);
    const digits = p.replace(/\D/g, '');
    if (digits.length >= 6) {
      out.add(digits);
      out.add(`+${digits}`);
    }
  });
  return [...out];
};

/* The request, checked. Unknown keys are refused, like the service's Joi. */
const parseQuery = (body) => {
  const b = body && typeof body === 'object' ? body : {};
  const unknown = Object.keys(b).filter((k) => !ALLOWED.includes(k));
  if (unknown.length) throw new Refusal(422, `"${unknown[0]}" is not allowed`);
  const scriptId = clean(b.scriptId);
  if (scriptId && !HEX.test(scriptId)) throw new Refusal(422, 'scriptId is not a script id.');
  const q = {
    scriptId,
    campaignNumberIds: idList(b.campaignNumberIds, 'campaignNumberIds', 200),
    contactIds: idList(b.contactIds, 'contactIds', 50),
    contactPhones: textList(b.contactPhones, 'contactPhones', 20, 32),
    serviceIds: textList(b.serviceIds, 'serviceIds', 50, 80),
    from: dateOf(b.from, 'from'),
    to: dateOf(b.to, 'to'),
    limit: DEFAULT_ROWS,
  };
  if (b.max_rows !== undefined) {
    const n = Number(b.max_rows);
    if (!Number.isInteger(n) || n < 1 || n > MAX_ROWS) throw new Refusal(422, `max_rows must be 1 to ${MAX_ROWS}.`);
    q.limit = n;
  }
  if (!q.scriptId && !q.campaignNumberIds.length && !q.contactIds.length && !q.contactPhones.length) {
    throw new Refusal(422, 'Say which script, lead, contact or number to read answers for.');
  }
  if (q.from && q.to && q.from > q.to) throw new Refusal(422, '"from" is after "to".');
  return q;
};

/* The Mongo filter: always the caller's company, always rows with answers;
   an agent's own calls only unless the role reads the company's. */
const buildFilter = (q, user) => {
  const company = clean(user && user.company_uuid);
  if (!company) throw new Refusal(401, 'No company on this request.');
  const filter = { company_uuid: company, script_answers: { $type: 'object' } };
  if (q.scriptId) filter.scriptId = q.scriptId;
  if (q.serviceIds.length) filter['serviceDetail.uuid'] = { $in: q.serviceIds };
  if (q.from || q.to) {
    filter.updatedAt = {};
    if (q.from) filter.updatedAt.$gte = q.from;
    if (q.to) filter.updatedAt.$lte = q.to;
  }
  const who = [];
  if (q.campaignNumberIds.length) who.push({ campaignNumberId: { $in: q.campaignNumberIds } });
  if (q.contactIds.length) who.push({ contactId: { $in: q.contactIds } });
  if (q.contactPhones.length) who.push({ contactPhone: { $in: phoneForms(q.contactPhones) } });
  if (who.length === 1) Object.assign(filter, who[0]);
  else if (who.length > 1) filter.$or = who;
  if (reachOf(user && user.role) === 'own') {
    const me = clean(user && user.user_uuid);
    if (!me) throw new Refusal(401, 'No user on this request.');
    filter['disposition.uuid'] = me;
  }
  return filter;
};

/* Only plain answer values reach the page. */
const answersOf = (raw) => {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.keys(raw)
    .slice(0, 50)
    .forEach((k) => {
      const v = raw[k];
      if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) out[k] = v;
    });
  return out;
};

const iso = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

const rowOf = (doc) => {
  const d = doc.disposition || {};
  const s = doc.serviceDetail || {};
  return {
    id: String(doc._id),
    at: iso(d.createdAt) || iso(doc.updatedAt),
    contactName: doc.contactName || null,
    contactPhone: doc.contactPhone || null,
    contactId: doc.contactId ? String(doc.contactId) : null,
    campaignNumberId: doc.campaignNumberId ? String(doc.campaignNumberId) : null,
    source: doc.source || null,
    service: { id: s.uuid || null, name: s.name || null, type: s.type || null },
    agent: { name: d.name || null, extension: d.extension || null, uuid: d.uuid || null },
    outcome: d.disposition || null,
    scriptId: doc.scriptId ? String(doc.scriptId) : null,
    answers: answersOf(doc.script_answers),
  };
};

const PROJECTION = {
  contactName: 1,
  contactPhone: 1,
  contactId: 1,
  campaignNumberId: 1,
  source: 1,
  serviceDetail: 1,
  disposition: 1,
  scriptId: 1,
  script_answers: 1,
  updatedAt: 1,
};

const readAnswers = async (Model, body, user) => {
  const q = parseQuery(body);
  const filter = buildFilter(q, user);
  const docs = await Model.find(filter, PROJECTION)
    .sort({ updatedAt: -1 })
    .limit(q.limit + 1)
    .lean();
  const truncated = docs.length > q.limit;
  const rows = docs.slice(0, q.limit).map(rowOf);
  return {
    reach: reachOf(user && user.role),
    rows,
    total: rows.length,
    truncated,
    max_rows: q.limit,
    from: q.from ? q.from.toISOString() : null,
    to: q.to ? q.to.toISOString() : null,
  };
};

const register = (router, path, deps) => {
  const { Auth, getTenantDB } = deps;
  router.post(`${path}call-script/answers`, Auth, async (req, res) => {
    try {
      const tenant = await getTenantDB(req.user || {});
      const Model = tenant && tenant.models && tenant.models.call_notes_with_disposition;
      if (!Model) throw new Refusal(503, 'Call records are not available on this server.');
      const result = await readAnswers(Model, req.body || {}, req.user || {});
      return res.status(200).send({ success: true, data: { message: 'Script answers', result } });
    } catch (error) {
      const status = error instanceof Refusal ? error.status : 422;
      if (!(error instanceof Refusal)) console.error('[' + MARK + ']', error && error.message);
      return res.status(status).json({ success: false, error: { message: (error && error.message) || 'Something went wrong.' } });
    }
  });
};

module.exports = { MARK, MAX_ROWS, reachOf, parseQuery, buildFilter, rowOf, readAnswers, register, Refusal };
