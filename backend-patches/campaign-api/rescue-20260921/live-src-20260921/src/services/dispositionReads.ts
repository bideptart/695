{
/* mcm:disposition-reads:v1 — three reads that the screens already ask for.
 *
 * CC-2  disposition/general-summary         Disposition Logs, the card grid and the filter dropdown
 * CC-2  disposition/general-single-summary  Disposition Logs, the drill-down table for one code
 * CC-3  notes-disposition/summary           Wrap-up code usage per queue (Performance > Reports)
 *
 * This file is the readable source. The patcher escapes it into the webpack
 * module wrapper the running bundle uses; it is never shipped as-is.
 *
 * Shapes are taken from the RUNNING bundle on 104.194.8.181, not from a source
 * tree: tenant models `campaign_number`, `Disposition`, `call_notes_with_disposition`
 * (config/ModelLoader.ts, loadTenantModels), main model `queues` (loadMainModels).
 *
 * Two facts about the stored data that this file must not paper over:
 *  - `call_notes_with_disposition.disposition` is cast through AgentDispositionSchema,
 *    which declares `fullName`/`user_uuid`. The browser sends `name`/`uuid`. Those two
 *    keys are dropped on write, so WHO chose a wrap-up code is not in the row. Only
 *    `extension` survives. We report by extension and say so.
 *  - The queue wrap-up payload (src/hooks/use-disposition-save.ts) sends `wrap_time_sec`
 *    and does NOT send `wrap_up_start` / `wrap_up_end`, so `wrap_up_start_time` and
 *    `wrap_up_end_time` are null on every QUEUE row. Durations are reported only where
 *    both timestamps are actually present, and the caveat list says when they are not.
 */
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.generalSummary = void 0;
exports.generalSingleSummary = void 0;
exports.queueWrapupSummary = void 0;

const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const DatabaseManager_1 = __webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts");
const BaseTenantRepository_1 = __webpack_require__(/*! @/repositories/BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
const ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ "./src/base/ResponseModel.ts");

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const MAX_ROWS = 500;
const MAX_RANGE_DAYS = 186;
const DAY_MS = 24 * 60 * 60 * 1000;

/* ---------- small shared helpers ---------- */

const ok = (response, result, message) =>
  response.status(200).send(new ResponseModel_1.ResponseModel({
    success: true,
    data: { message: message || "Success", result },
  }));

const fail = (response, status, message) =>
  response.status(status).send(new ResponseModel_1.ResponseModel({
    success: false,
    error: { message },
  }));

/** A date edge, or null when absent; `end` pushes an undated day to its last millisecond. */
const edge = (value, end) => {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const d = new Date(dateOnly ? (end ? raw + "T23:59:59.999Z" : raw + "T00:00:00.000Z") : raw);
  return Number.isFinite(d.getTime()) ? d : undefined; // undefined = given but unreadable
};

/** {from,to} or a thrown-shaped {error} — both edges optional, but a bad one is refused. */
const range = (body) => {
  const from = edge(body && (body.from || (body.filter_date || {}).from), false);
  const to = edge(body && (body.to || (body.filter_date || {}).to), true);
  if (from === undefined || to === undefined) return { error: "The date range is not valid." };
  if (from && to && from.getTime() > to.getTime()) return { error: "The range ends before it starts." };
  if (from && to && (to.getTime() - from.getTime()) / DAY_MS > MAX_RANGE_DAYS) {
    return { error: "Pick at most 186 days at a time." };
  }
  return { from, to };
};

/** Every value carried by filters whose key is one of `keys`, flattened and de-duplicated. */
const filterValues = (body, keys) => {
  const filters = Array.isArray(body && body.filters) ? body.filters : [];
  const out = [];
  for (const f of filters) {
    if (!f || !keys.includes(String(f.key || ""))) continue;
    const v = f.value;
    for (const one of Array.isArray(v) ? v : [v]) {
      const s = String(one == null ? "" : one).trim();
      if (s) out.push(s);
    }
  }
  return Array.from(new Set(out));
};

/** The disposition code as a plain string, whatever shape the row stored it in. */
const codeOf = (value) => {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "object") return String(value.name || value.disposition || "").trim();
  return String(value).trim();
};

/** company_uuid = mine, or unset — the seeded defaults carry no company (DispositionRepository.list). */
const companyScope = (companyUuid) => ({
  $or: [
    { company_uuid: String(companyUuid) },
    { company_uuid: null },
    { company_uuid: { $exists: false } },
  ],
});

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* ---------- CC-2: the card grid and the filter dropdown ---------- */

/* Every code in the company's catalogue, with how many campaign leads carry it.
   Codes that exist only on leads (the catalogue row was deleted) are listed too,
   so the counts on the screen add up to the leads that exist. A code with no
   leads is returned with count 0 — the screen renders it and does not make it
   clickable, which is what the dropdown needs. */
const generalSummary = async (request, response) => {
  try {
    const user = request.user || {};
    const companyUuid = String(user.company_uuid || "");
    if (!companyUuid) return fail(response, 422, "No company on this session.");
    const body = request.body || {};

    const r = range(body);
    if (r.error) return fail(response, 422, r.error);

    const wanted = filterValues(body, ["dispositionName", "disposition", "name"]);
    const campaignId = String(body.campaignId || "").trim();
    if (campaignId && !OBJECT_ID.test(campaignId)) {
      return fail(response, 422, "The provided campaign ID is invalid.");
    }

    const tenantDB = await BaseTenantRepository_1.BaseTenantRepository.getTenantDBFromUser(user);
    const DispositionModel = tenantDB.models.Disposition;
    const CampaignNumberModel = tenantDB.models.campaign_number;
    if (!DispositionModel || !CampaignNumberModel) {
      return fail(response, 500, "The disposition tables are not loaded for this tenant.");
    }

    const match = { company_uuid: String(companyUuid) };
    if (campaignId) match.campaignId = new mongoose_1.Types.ObjectId(campaignId);
    if (r.from || r.to) {
      match.startExecutionDate = {};
      if (r.from) match.startExecutionDate.$gte = r.from;
      if (r.to) match.startExecutionDate.$lte = r.to;
    }

    const [catalogue, grouped] = await Promise.all([
      DispositionModel.find(companyScope(companyUuid), {
        disposition: 1, dispositionType: 1, company_uuid: 1, createdAt: 1,
      }).lean(),
      CampaignNumberModel.aggregate([
        { $match: match },
        { $group: { _id: "$disposition.disposition", count: { $sum: 1 } } },
      ]),
    ]);

    /* Counts keyed by the code name, case-insensitively — a catalogue row and a
       lead written before a rename must not show up as two different codes. */
    const counts = new Map();
    for (const row of grouped) {
      const name = codeOf(row && row._id);
      if (!name) continue;
      const key = name.toLowerCase();
      const prev = counts.get(key);
      counts.set(key, { name: prev ? prev.name : name, count: (prev ? prev.count : 0) + Number(row.count || 0) });
    }

    const result = [];
    const seen = new Set();
    for (const doc of catalogue) {
      const name = String(((doc && doc.disposition) || {}).name || "").trim();
      if (!name) continue;
      const key = name.toLowerCase();
      seen.add(key);
      const hit = counts.get(key);
      result.push({
        dispositionId: String(doc._id),
        dispositionName: name,
        count: hit ? hit.count : 0,
        dispositionType: doc.dispositionType || null,
        /* Spread rather than pick: if a colour is ever stored under `disposition`
           the screen gets it. The live schema has none, so today this is
           {name, description, parent} and colorCode is absent — the card falls
           back to its own colour. We do not invent one. */
        agentDisposition: Object.assign({ _id: String(doc._id) }, doc.disposition || {}),
      });
    }
    for (const [key, hit] of counts) {
      if (seen.has(key)) continue;
      result.push({
        dispositionId: null,
        dispositionName: hit.name,
        count: hit.count,
        dispositionType: null,
        /* No catalogue row: the code was deleted after leads were labelled with it. */
        agentDisposition: { _id: null, name: hit.name, deleted: true },
      });
    }

    const narrowed = wanted.length
      ? result.filter((row) => wanted.some((w) => w.toLowerCase() === row.dispositionName.toLowerCase()))
      : result;

    narrowed.sort((a, b) => (b.count - a.count) || a.dispositionName.localeCompare(b.dispositionName));
    return ok(response, narrowed, "Disposition summary retrieved successfully");
  } catch (error) {
    return fail(response, 422, (error && error.message) || "Could not read the disposition summary.");
  }
};
exports.generalSummary = generalSummary;

/* ---------- CC-2: the drill-down table for one code ---------- */

/* The leads carrying one disposition code, a page at a time.
   Field names are the ones the table renders (src/pages/auto-dialer/disposition-logs):
   `callStatus` is the stored requestStatus and `totalAttempts` the stored
   totalCallAttempts — renamed here, not in the database. */
const generalSingleSummary = async (request, response) => {
  try {
    const user = request.user || {};
    const companyUuid = String(user.company_uuid || "");
    if (!companyUuid) return fail(response, 422, "No company on this session.");
    const body = request.body || {};

    const r = range(body);
    if (r.error) return fail(response, 422, r.error);

    const wanted = filterValues(body, ["dispositionName", "disposition", "name"]);
    if (!wanted.length) return fail(response, 422, "Name the disposition to list.");

    const campaignId = String(body.campaignId || "").trim();
    if (campaignId && !OBJECT_ID.test(campaignId)) {
      return fail(response, 422, "The provided campaign ID is invalid.");
    }

    const page = Math.max(Number(body.page) || 1, 1);
    const limit = Math.min(Math.max(Number(body.limit) || 10, 1), 200);
    const skip = (page - 1) * limit;
    const search = String(body.search || "").trim();

    const sortKey = String(((body.sort || {}).key) || "startExecutionDate");
    const allowedSort = ["startExecutionDate", "createdAt", "updatedAt", "contactName", "totalCallAttempts"];
    const sortField = allowedSort.includes(sortKey) ? sortKey : "startExecutionDate";
    const sortDir = (body.sort && body.sort.desc === false) ? 1 : -1;

    const tenantDB = await BaseTenantRepository_1.BaseTenantRepository.getTenantDBFromUser(user);
    const CampaignNumberModel = tenantDB.models.campaign_number;
    if (!CampaignNumberModel) return fail(response, 500, "The campaign lead table is not loaded for this tenant.");

    const match = {
      company_uuid: String(companyUuid),
      "disposition.disposition": { $in: wanted.map((w) => new RegExp("^" + escapeRegex(w) + "$", "i")) },
    };
    if (campaignId) match.campaignId = new mongoose_1.Types.ObjectId(campaignId);
    if (r.from || r.to) {
      match.startExecutionDate = {};
      if (r.from) match.startExecutionDate.$gte = r.from;
      if (r.to) match.startExecutionDate.$lte = r.to;
    }
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      match.$or = [{ contactName: rx }, { contactNumber: rx }, { contactEmail: rx }];
    }

    const [totalItems, docs] = await Promise.all([
      CampaignNumberModel.countDocuments(match),
      CampaignNumberModel.find(match, {
        contactName: 1, contactNumber: 1, contactEmail: 1, startExecutionDate: 1,
        requestStatus: 1, systemDisposition: 1, disposition: 1, totalCallAttempts: 1,
        remainingCallAttempts: 1, sipcallDetail: 1, campaignId: 1, billSec: 1, duration: 1,
      }).sort({ [sortField]: sortDir }).skip(skip).limit(limit).lean(),
    ]);

    const rows = docs.map((d) => ({
      _id: String(d._id),
      contactName: d.contactName || null,
      contactNumber: d.contactNumber || null,
      contactEmail: d.contactEmail || null,
      startExecutionDate: d.startExecutionDate || null,
      /* The table's column names. The stored names are requestStatus and
         totalCallAttempts; renamed here so the screen needs no change. */
      callStatus: d.requestStatus || null,
      systemDisposition: d.systemDisposition || null,
      disposition: d.disposition || null,
      totalAttempts: Number(d.totalCallAttempts || 0),
      remainingCallAttempts: Number(d.remainingCallAttempts || 0),
      sipcallDetail: Array.isArray(d.sipcallDetail) ? d.sipcallDetail : [],
      campaignId: d.campaignId ? String(d.campaignId) : null,
      billSec: Number(d.billSec || 0),
      duration: Number(d.duration || 0),
    }));

    return ok(response, {
      rows,
      totalItems,
      totalPages: totalItems > 0 ? Math.ceil(totalItems / limit) : 0,
      currentPage: page,
      limit,
    }, "Disposition logs retrieved successfully");
  } catch (error) {
    return fail(response, 422, (error && error.message) || "Could not read the disposition logs.");
  }
};
exports.generalSingleSummary = generalSingleSummary;

/* ---------- CC-3: wrap-up code usage per queue ---------- */

/* What agents actually chose at the end of queue calls, per queue and per code,
   over a date range. Reads the rows that notes-disposition/save writes.
   A queue is matched on `serviceDetail.uuid` (a plain string, because
   serviceDetail is typed Object and is never cast) OR on `queueUuid` (declared
   ObjectId and therefore cast on write). Both are checked, because which one a
   row carries depends on what the browser sent. */
const queueWrapupSummary = async (request, response) => {
  try {
    const user = request.user || {};
    const companyUuid = String(user.company_uuid || "");
    if (!companyUuid) return fail(response, 422, "No company on this session.");
    const body = request.body || {};

    const r = range(body);
    if (r.error) return fail(response, 422, r.error);

    const askedRaw = []
      .concat(body.queueUuid == null ? [] : body.queueUuid)
      .concat(body.queueUuids == null ? [] : body.queueUuids)
      .concat(filterValues(body, ["queueUuid", "queue"]))
      .map((v) => String(v == null ? "" : v).trim())
      .filter(Boolean);
    const asked = Array.from(new Set(askedRaw));
    const bad = asked.filter((id) => !OBJECT_ID.test(id));
    if (bad.length) return fail(response, 422, "A queue id must be a 24-character queue id.");

    const tenantDB = await BaseTenantRepository_1.BaseTenantRepository.getTenantDBFromUser(user);
    const NotesModel = tenantDB.models.call_notes_with_disposition;
    if (!NotesModel) return fail(response, 500, "The wrap-up table is not loaded for this tenant.");

    const match = { company_uuid: String(companyUuid), source: "QUEUE" };
    if (r.from || r.to) {
      match.createdAt = {};
      if (r.from) match.createdAt.$gte = r.from;
      if (r.to) match.createdAt.$lte = r.to;
    }
    if (asked.length) {
      match.$or = [
        { "serviceDetail.uuid": { $in: asked } },
        { queueUuid: { $in: asked.map((id) => new mongoose_1.Types.ObjectId(id)) } },
      ];
    }

    const grouped = await NotesModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: {
            queue: { $ifNull: ["$serviceDetail.uuid", { $toString: "$queueUuid" }] },
            code: "$disposition.disposition",
            extension: "$disposition.extension",
          },
          count: { $sum: 1 },
          last_at: { $max: "$createdAt" },
          /* A row is 'named' only if fullName is a string with something in it.
             $type guards the case where an old row has no such field at all. */
          named: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: [{ $type: "$disposition.fullName" }, "string"] },
                    { $ne: [{ $trim: { input: "$disposition.fullName" } }, ""] },
                  ],
                },
                1, 0,
              ],
            },
          },
          /* Only rows that actually carry both stamps contribute a duration. */
          timed: {
            $sum: {
              $cond: [
                { $and: [{ $ne: ["$wrap_up_start_time", null] }, { $ne: ["$wrap_up_end_time", null] }] },
                1, 0,
              ],
            },
          },
          wrap_seconds_total: {
            $sum: {
              $cond: [
                { $and: [{ $ne: ["$wrap_up_start_time", null] }, { $ne: ["$wrap_up_end_time", null] }] },
                { $divide: [{ $subtract: ["$wrap_up_end_time", "$wrap_up_start_time"] }, 1000] },
                0,
              ],
            },
          },
        },
      },
      { $sort: { count: -1 } },
      { $limit: MAX_ROWS + 1 },
    ]);

    const truncated = grouped.length > MAX_ROWS;
    const useable = grouped.slice(0, MAX_ROWS);

    /* Fold the (queue, code, extension) groups into queue -> code -> by-extension. */
    const queues = new Map();
    let rowsCounted = 0;
    let timedRows = 0;
    /* mcm:disposition-caveat-scope:v1 - counted, not assumed: how many of these rows carry an agent name. */
    let namedRows = 0;
    for (const g of useable) {
      const queueId = String((g._id && g._id.queue) || "").trim() || "unassigned";
      const code = codeOf(g._id && g._id.code) || "No disposition";
      const extension = String((g._id && g._id.extension) || "").trim() || null;
      const n = Number(g.count || 0);
      rowsCounted += n;
      timedRows += Number(g.timed || 0);
      namedRows += Number(g.named || 0);

      if (!queues.has(queueId)) queues.set(queueId, { queueUuid: queueId, queueName: null, total: 0, codes: new Map() });
      const q = queues.get(queueId);
      q.total += n;
      if (!q.codes.has(code)) q.codes.set(code, { code, count: 0, last_at: null, timed: 0, wrap_seconds_total: 0, by_extension: [] });
      const c = q.codes.get(code);
      c.count += n;
      c.timed += Number(g.timed || 0);
      c.wrap_seconds_total += Number(g.wrap_seconds_total || 0);
      if (g.last_at && (!c.last_at || new Date(g.last_at) > new Date(c.last_at))) c.last_at = g.last_at;
      c.by_extension.push({ extension, count: n });
    }

    /* Queue names come from the main database, as the script answers report does. */
    const ids = Array.from(queues.keys()).filter((id) => OBJECT_ID.test(id));
    if (ids.length) {
      try {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const QueueModel = mainDB && mainDB.models && mainDB.models.queues;
        if (QueueModel) {
          const named = await QueueModel.find(
            { _id: { $in: ids.map((id) => new mongoose_1.Types.ObjectId(id)) }, company_uuid: String(companyUuid) },
            { name: 1, extension: 1 },
          ).lean();
          for (const q of named) {
            const hit = queues.get(String(q._id));
            if (hit) { hit.queueName = q.name || null; hit.queueExtension = q.extension || null; }
          }
        }
      } catch (nameError) {
        /* A name is a label, never the figure. The counts stand without it. */
        console.warn("[disposition-reads] queue names unavailable:", (nameError && nameError.message) || nameError);
      }
    }

    const out = Array.from(queues.values())
      .map((q) => ({
        queueUuid: q.queueUuid,
        queueName: q.queueName,
        queueExtension: q.queueExtension || null,
        total: q.total,
        codes: Array.from(q.codes.values())
          .map((c) => ({
            code: c.code,
            count: c.count,
            last_at: c.last_at,
            /* null, not 0, when nothing was timed — a zero would read as "instant". */
            avg_wrap_seconds: c.timed > 0 ? Math.round(c.wrap_seconds_total / c.timed) : null,
            timed_rows: c.timed,
            by_extension: c.by_extension.sort((a, b) => b.count - a.count),
          }))
          .sort((a, b) => (b.count - a.count) || a.code.localeCompare(b.code)),
      }))
      .sort((a, b) => (b.total - a.total) || String(a.queueName || a.queueUuid).localeCompare(String(b.queueName || b.queueUuid)));

    const caveats = [];
    if (rowsCounted > 0 && timedRows === 0) {
      caveats.push("No wrap-up durations: the queue save sends wrap_time_sec, not wrap_up_start/wrap_up_end, so wrap_up_start_time and wrap_up_end_time are null on these rows. Counts are exact; average wrap time is not available.");
    }
    /* Say it only when the rows actually counted show it, and say how many.
       Before CC-13 every row was unnamed and this fires on every reply, exactly as
       it did when the sentence was hardcoded. After CC-13 it goes quiet by itself
       as named rows replace unnamed ones. No deploy date appears anywhere. */
    if (rowsCounted > 0 && namedRows < rowsCounted) {
      caveats.push((rowsCounted - namedRows) + " of " + rowsCounted + " counted rows carry no agent name, so those rows are identified by extension only. Their disposition was cast through a schema declaring fullName and user_uuid while the client sent name and uuid, so the name and id were dropped on write.");
    }
    if (truncated) caveats.push("More than " + MAX_ROWS + " queue/code/agent combinations matched; the list is cut off. Narrow the date range or name a queue.");

    return ok(response, {
      from: r.from ? r.from.toISOString() : null,
      to: r.to ? r.to.toISOString() : null,
      narrowed_to: asked,
      queues: out,
      totals: { rows: rowsCounted, queues: out.length, timed_rows: timedRows, named_rows: namedRows },
      truncated,
      caveats,
    }, "Queue wrap-up summary retrieved successfully");
  } catch (error) {
    return fail(response, 422, (error && error.message) || "Could not read the queue wrap-up summary.");
  }
};
exports.queueWrapupSummary = queueWrapupSummary;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dispositionReads.ts?
}