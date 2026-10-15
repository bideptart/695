'use strict';
/*
 * MCM_DIALER_READY_AGENTS_V1 - the real DialerEngine from campaign-api's
 * bundle, run against fake models: the 13 Oct fault on the bundle as it is,
 * and the owner's rule on the bundle after this patch.
 *
 * Reads the bundle (MCM_BUNDLE, default the production one) and campaign-api's
 * node_modules (moment) - read-only. The patched copy is written to a temp
 * directory by patch_bundle.py; nothing under /var/www is changed. Skipped when
 * there is no bundle (e.g. on a laptop).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');

const APP = process.env.MCM_APP || '/var/www/prod/campaign-api';
const BUNDLE = process.env.MCM_BUNDLE || path.join(APP, 'dist/src/index.js');
const HELPER_ABS = path.join(APP, 'dist/mcm-ready-agents.cjs');
const LIVE_ABS = path.join(APP, 'dist/mcm-live-phones.cjs');
const LOCAL_HELPER = path.join(__dirname, '..', 'mcm-ready-agents.cjs');
const PATCHER = path.join(__dirname, '..', 'patch_bundle.py');
const MARK = 'MCM_DIALER_READY_AGENTS_V1';

const haveBundle = fs.existsSync(BUNDLE);
let appRequire = null;
try {
  appRequire = createRequire(path.join(APP, 'package.json'));
  appRequire.resolve('moment-timezone');
} catch {
  appRequire = null;
}
const skip = !haveBundle || !appRequire ? 'no campaign-api bundle / node_modules here' : false;

/* ── the bundle, as modules ─────────────────────────────────────────────── */
const loadModules = (file) => {
  const mods = {};
  let name = null;
  for (const ln of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\/\*\*\*\/ "([^"]+)"/.exec(ln);
    if (m) {
      name = m[1];
      continue;
    }
    if (name && ln.startsWith('eval("')) {
      const s = ln.slice(5);
      let j = 1;
      while (j < s.length) {
        if (s[j] === '\\') {
          j += 2;
          continue;
        }
        if (s[j] === '"') break;
        j += 1;
      }
      mods[name] = JSON.parse(s.slice(0, j + 1));
      name = null;
    }
  }
  return mods;
};

let patchedFile = null;
const bundles = () => {
  if (!patchedFile) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-ready-'));
    patchedFile = path.join(dir, 'index.js');
    fs.copyFileSync(BUNDLE, patchedFile);
    if (!fs.readFileSync(patchedFile, 'utf8').includes(MARK)) {
      execFileSync('python3', [PATCHER, patchedFile, HELPER_ABS, '--apply'], { stdio: 'pipe' });
    }
  }
  return { patched: loadModules(patchedFile), original: fs.readFileSync(BUNDLE, 'utf8').includes(MARK) ? null : loadModules(BUNDLE) };
};

/* ── a small in-memory MongoDB ──────────────────────────────────────────── */
const isPlain = (v) => v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof ObjectId) && !Array.isArray(v);
class ObjectId {
  constructor(v) {
    this.v = String(v ?? Math.random().toString(16).slice(2, 26));
  }
  toString() {
    return this.v;
  }
  static isValid() {
    return true;
  }
}
const getPath = (doc, p) =>
  p.split('.').reduce((acc, k) => {
    if (acc == null) return undefined;
    if (Array.isArray(acc)) return acc.map((x) => x?.[k]).flat();
    return acc[k];
  }, doc);
const eq = (val, x) => {
  if (Array.isArray(val)) return val.some((v) => eq(v, x));
  if (x === null) return val === null || val === undefined;
  if (val === null || val === undefined) return false;
  if (val instanceof Date || x instanceof Date) return +val === +x;
  return String(val) === String(x);
};
const num = (v) => (v instanceof Date ? +v : Number(v));
const matchVal = (val, cond) => {
  if (isPlain(cond) && Object.keys(cond).some((k) => k.startsWith('$'))) {
    return Object.entries(cond).every(([op, arg]) => {
      if (op === '$in') return arg.some((x) => eq(val, x));
      if (op === '$ne') return !eq(val, arg);
      if (op === '$gt') return val != null && num(val) > num(arg);
      if (op === '$lte') return val != null && num(val) <= num(arg);
      if (op === '$exists') return (val !== undefined) === Boolean(arg);
      if (op === '$not') return !matchVal(val, arg);
      if (op === '$elemMatch') return Array.isArray(val) && val.some((el) => matches(el, arg));
      throw new Error('fake db: unsupported ' + op);
    });
  }
  return eq(val, cond);
};
const matches = (doc, filter = {}) =>
  Object.entries(filter || {}).every(([k, cond]) => {
    if (k === '$or') return cond.some((f) => matches(doc, f));
    if (k === '$and') return cond.every((f) => matches(doc, f));
    return matchVal(getPath(doc, k), cond);
  });
const applyUpdate = (doc, update) => {
  for (const [k, v] of Object.entries(update.$set || {})) doc[k] = v;
  for (const [k, v] of Object.entries(update.$pull || {})) {
    if (Array.isArray(doc[k])) doc[k] = doc[k].filter((el) => !matches(el, v));
  }
};
class Coll {
  constructor(docs = []) {
    this.docs = docs;
    this.failFind = null;
  }
  query(list) {
    let out = list.slice();
    const q = {
      select: () => q,
      sort: (spec) => {
        const [[k, dir]] = Object.entries(spec);
        out.sort((a, b) => (num(a[k] ?? 0) - num(b[k] ?? 0)) * dir);
        return q;
      },
      limit: (n) => {
        out = out.slice(0, n);
        return q;
      },
      lean: async () => out,
      toArray: async () => out,
    };
    return q;
  }
  find(filter) {
    if (this.failFind) throw this.failFind;
    return this.query(this.docs.filter((d) => matches(d, filter)));
  }
  findOne(filter) {
    const hit = this.docs.find((d) => matches(d, filter)) || null;
    return { lean: async () => hit, select() { return this; } };
  }
  async updateOne(filter, update, opts = {}) {
    const doc = this.docs.find((d) => matches(d, filter));
    if (doc) {
      applyUpdate(doc, update);
      return { matchedCount: 1, modifiedCount: 1 };
    }
    if (opts.upsert) {
      if (filter._id !== undefined && this.docs.some((d) => eq(d._id, filter._id))) {
        const err = new Error('E11000 duplicate key');
        err.code = 11000;
        throw err;
      }
      const fresh = { _id: filter._id };
      applyUpdate(fresh, update);
      this.docs.push(fresh);
      return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
    }
    return { matchedCount: 0, modifiedCount: 0 };
  }
  async updateMany(filter, update) {
    const hits = this.docs.filter((d) => matches(d, filter));
    hits.forEach((d) => applyUpdate(d, update));
    return { matchedCount: hits.length, modifiedCount: hits.length };
  }
}
class LeadColl extends Coll {
  async aggregate() {
    const now = Date.now();
    const due = (d) => d.isDnc !== true && (d.startExecutionDate == null || +d.startExecutionDate <= now);
    const c = (f) => this.docs.filter(f).length;
    return [{
      total: this.docs.length,
      dnc: c((d) => d.isDnc === true),
      due: c((d) => d.requestStatus === 'SCHEDULED' && due(d)),
      future: c((d) => d.requestStatus === 'SCHEDULED' && d.startExecutionDate != null && +d.startExecutionDate > now),
      callbacks: c((d) => d.requestStatus === 'CALLBACK_SCHEDULED' && due(d)),
      inProgress: c((d) => d.requestStatus === 'IN_PROCESS'),
      completed: c((d) => d.requestStatus === 'COMPLETED'),
      exhausted: 0,
    }];
  }
}

/* ── one world: a company, a campaign queue, a sales queue, two people ──── */
const DOMAIN = '1787400463485.mycountrymobile.com';
const PEOPLE = [
  { uuid: 'u-owner', ext: '1000' },
  { uuid: 'u-neel', ext: '7242' },
];

const world = (opts = {}) => {
  const nowSec = Math.floor(Date.now() / 1000);
  const campaignOid = new ObjectId('6ace01d14aa780d3f1bb72b2');
  const campaign = {
    _id: campaignOid,
    name: 'Test Progressive Campaign',
    domain: DOMAIN,
    company_uuid: 'co-1',
    campaignStatus: 'PROCESSING',
    dialMethod: opts.mode || 'PROGRESSIVE',
    callerId: ['+14155550000'],
    dialerSetting: { wrapup_time: opts.wrap ?? 0, max_ring_time: 30 },
    timezone: 'UTC',
    members: PEOPLE.map((p) => ({ user_uuid: p.uuid, extension: p.ext })),
  };
  const CQ = new ObjectId('q-campaign');
  const SQ = new ObjectId('q-sales');
  const agentRow = (p, queue, status, extra = {}) => ({
    _id: new ObjectId(),
    queue_uuid: queue,
    name: `${p.ext}@${DOMAIN}`,
    status,
    state: status === 'Logged Out' ? 'Logged Out' : 'Waiting',
    user_detail: { user_uuid: p.uuid, extension: p.ext, name: `Agent ${p.ext}` },
    ...extra,
  });
  /* The campaign queue's rows say Available (a new member starts Available;
     Join and the ring claim write Available too). */
  const agents = PEOPLE.map((p) => agentRow(p, CQ, 'Available', { last_status_change: nowSec - 3600 }));
  /* Each person's duty as the portal shows it: their sales-queue row, newest. */
  const duty = opts.duty || {};
  for (const p of PEOPLE) {
    const d = duty[p.ext] || 'off';
    const status = d === 'on' ? 'Available' : d === 'break' ? 'On Break' : 'Logged Out';
    agents.push(agentRow(p, SQ, status, { last_status_change: nowSec - 60, ...(opts.salesExtra?.[p.ext] || {}) }));
    if (d === 'on') agents[PEOPLE.indexOf(p)].last_status_change = nowSec - 60;
  }
  if (opts.duplicateRowFor) {
    const p = PEOPLE.find((x) => x.ext === opts.duplicateRowFor);
    agents.push(agentRow(p, CQ, 'Available', { last_status_change: nowSec - 3600 }));
  }
  const joined = opts.joined || [];
  const roster = new Coll(
    joined.length
      ? [{ campaignDetail: { campaignId: String(campaignOid), companyId: 'co-1' }, userDetail: PEOPLE.filter((p) => joined.includes(p.ext)).map((p) => ({ user_uuid: p.uuid, extension: p.ext })) }]
      : [],
  );
  const leads = new LeadColl(
    Array.from({ length: opts.leads ?? 4 }, (_, i) => ({
      _id: new ObjectId(`lead-${i}`),
      campaignId: campaignOid,
      requestStatus: 'SCHEDULED',
      startExecutionDate: null,
      reservedTo: null,
      reservationExpiresAt: null,
      contactNumber: `+1415555010${i}`,
      contactName: `Lead ${i}`,
      createdAt: new Date(Date.now() - (10 - i) * 1000),
      updatedAt: new Date(),
    })),
  );
  const reservations = new Coll([]);
  const models = {
    queues: new Coll([
      { _id: CQ, campaign_uuid: String(campaignOid), company_uuid: 'co-1', extension: '7853', domain: DOMAIN },
      { _id: SQ, company_uuid: 'co-1', extension: '5000', domain: DOMAIN },
    ]),
    Agent: new Coll(agents),
    user_session: new Coll(PEOPLE.map((p) => ({ userUuid: p.uuid, online: true, status: 'online' }))),
    campaign_event_logs: roster,
    campaign: new Coll([campaign]),
  };
  const mainDB = { models, db: { collection: (n) => (n === 'agent_reservations' ? reservations : new Coll()) } };
  const tenantDB = { models: { campaign_number: leads, campaign_call_logs: new LeadColl([]) } };
  return { campaign, models, mainDB, tenantDB, leads, roster, reservations, agents };
};

const boot = (mods, w) => {
  const published = [];
  const nodeRequire = (p) => {
    if (p === HELPER_ABS) return require(LOCAL_HELPER);
    if (p === LIVE_ABS) return { livePhones: async () => null, hasLivePhone: () => true };
    return require(p);
  };
  const externals = {
    crypto: require('crypto'),
    mongoose: { Types: { ObjectId } },
    moment: appRequire('moment'),
    'moment-timezone': appRequire('moment-timezone'),
    'google-libphonenumber': appRequire('google-libphonenumber'),
    './src/config/DatabaseManager.ts': { __esModule: true, default: { getInstance: () => ({ getMainDB: async () => w.mainDB, getTenantConnection: async () => w.tenantDB }) } },
    './src/helpers/CommonHelper.ts': { __esModule: true, default: { deriveTenantDbNameFromDomain: () => 'mcm_test' } },
    './src/nats/NatsController.ts': { NatsController: { publish: (subject, payload) => published.push({ subject, payload }), subscribe: async () => {} } },
    './src/repositories/CampaignRepository.ts': { CampaignRepository: { numberIsOnDncList: async () => false, contactActivityCallSave: async () => {}, refreshAnalyticsForCampaign: async () => {} } },
    './src/services/dialer/jurisdictions.ts': { jurisdictionFor: () => ({ abandon: { capPercent: 3, windowHours: 720 } }), leadCallingWindow: () => ({ open: true }) },
    /* The portal's own duty reader, compiled from the bundle's QueueRepository source. */
    './src/repositories/QueueRepository.ts': { QueueRepository: portalDutyClass(mods) },
  };
  const cache = {};
  const req = (id) => {
    if (id in externals) return externals[id];
    if (cache[id]) return cache[id].exports;
    if (!(id in mods)) throw new Error('module not in bundle: ' + id);
    const module = { exports: {} };
    cache[id] = module;
    new Function('module', 'exports', '__webpack_require__', 'require', mods[id]).call(module.exports, module, module.exports, req, nodeRequire);
    return module.exports;
  };
  const { DialerEngine } = req('./src/services/dialer/DialerEngine.ts');
  const { CampaignLiveState } = req('./src/services/dialer/CampaignLiveState.ts');
  const state = new CampaignLiveState(w.campaign);
  const originates = () => published.filter((p) => p.subject === 'campaign-system-events-response').map((p) => p.payload[0]);
  return { DialerEngine, state, originates, tick: () => DialerEngine.runCampaign(state) };
};

/* QueueRepository.dutyOfRow and ON_CALL_STATUSES, lifted from the bundle. */
const portalDutyClass = (mods) => {
  const src = mods['./src/repositories/QueueRepository.ts'];
  const statuses = /static ON_CALL_STATUSES = (\[[^\]]*\]);/.exec(src);
  const start = src.indexOf('    static dutyOfRow(row) {');
  const end = src.indexOf('\n    }\n', start);
  if (!statuses || start < 0 || end < 0) throw new Error('QueueRepository.dutyOfRow not found in the bundle');
  // eslint-disable-next-line no-new-func
  return new Function(`return class QueueRepository { static ON_CALL_STATUSES = ${statuses[1]}; ${src.slice(start, end + 6)} };`)();
};

const quiet = async (fn) => {
  const { log, error, warn } = console;
  const lines = [];
  console.log = (...a) => lines.push(a.join(' '));
  console.error = (...a) => lines.push(a.join(' '));
  console.warn = (...a) => lines.push(a.join(' '));
  try {
    return { value: await fn(), lines };
  } finally {
    console.log = log;
    console.error = error;
    console.warn = warn;
  }
};

const run = async (which, opts, steps = 1) => {
  const b = bundles();
  const mods = b[which];
  require(LOCAL_HELPER)._reset();
  /* MCM_CAMPAIGN_DELIVERY_V1: the queue service is a fake here; by default it
     has no opinion (404), which is the rules exactly as before. */
  require(LOCAL_HELPER)._setQueueViewReader(opts.queueView || (async () => ({ unsupported: true })));
  const w = world(opts);
  const e = boot(mods, w);
  const { lines } = await quiet(async () => {
    for (let i = 0; i < steps; i += 1) await e.tick();
  });
  return { ...e, w, lines };
};

test('13 Oct as it is today: nobody joined, both off duty in the portal, yet both leads ring', { skip }, async (t) => {
  const b = bundles();
  if (!b.original) return t.skip('the bundle is already patched');
  const r = await run('original', { joined: [], duty: {} });
  assert.equal(r.originates().length, 2, 'the fault: one line per Available campaign row');
});

test('patched: nobody joined, both off duty -> nothing is dialled', { skip }, async () => {
  const r = await run('patched', { joined: [], duty: {} });
  assert.equal(r.originates().length, 0);
  assert.ok(r.lines.some((l) => /has not joined/.test(l)), 'the reason is logged');
});

test('patched: both joined but off duty in the portal -> nothing is dialled', { skip }, async () => {
  const r = await run('patched', { joined: ['1000', '7242'], duty: {} });
  assert.equal(r.originates().length, 0);
});

test('patched: on duty but never joined -> nothing is dialled', { skip }, async () => {
  const r = await run('patched', { joined: [], duty: { 1000: 'on', 7242: 'on' } });
  assert.equal(r.originates().length, 0);
});

test('patched: one agent joined and Ready -> one lead, held for that agent; nothing more while it rings', { skip }, async () => {
  const r = await run('patched', { joined: ['1000'], duty: { 1000: 'on', 7242: 'on' } }, 3);
  const calls = r.originates();
  assert.equal(calls.length, 1);
  const holds = r.w.reservations.docs.filter((d) => d.expires_at > Date.now() / 1000);
  assert.equal(holds.length, 1);
  assert.equal(holds[0]._id, `1000@${DOMAIN}`);
});

test('patched: one agent - connected, then wrap-up, then the next lead (one by one)', { skip }, async () => {
  const r = await run('patched', { joined: ['1000'], duty: { 1000: 'on' }, wrap: 30 });
  assert.equal(r.originates().length, 1);
  const call = Array.from(r.state.calls.values())[0];
  /* Connected: bridged to agent 1000, the engine releases the hold. */
  call.status = 'talking';
  call.bridgedAt = Date.now() - 20000;
  call.answeredAt = call.bridgedAt;
  call.agentExtension = '1000';
  r.w.reservations.docs.forEach((d) => (d.expires_at = 0));
  await quiet(() => r.tick());
  assert.equal(r.originates().length, 1, 'on the call: no second lead');
  /* Completed 5 s ago; wrap-up is 30 s. */
  call.status = 'ended';
  call.endedAt = Date.now() - 5000;
  call.outcome = 'ANSWERED';
  call.writtenBack = true;
  r.w.leads.docs.find((d) => String(d._id) === call.campaignNumberId).requestStatus = 'COMPLETED';
  r.state.leadsRefreshedAt = 0;
  await quiet(() => r.tick());
  assert.equal(r.originates().length, 1, 'in wrap-up: no next lead yet');
  /* Time passes: the call ended 40 s ago, so the 30 s wrap-up ended 10 s ago. */
  call.endedAt = Date.now() - 40000;
  r.state.mcmReadyCallEnds.set('1000', Math.floor(call.endedAt / 1000));
  await quiet(() => r.tick());
  assert.equal(r.originates().length, 2, 'wrap-up over: the next lead');
  await quiet(() => r.tick());
  assert.equal(r.originates().length, 2, 'and only one at a time');
});

test('patched: two agents joined and Ready -> two lines; one busy on another queue -> one line', { skip }, async () => {
  let r = await run('patched', { joined: ['1000', '7242'], duty: { 1000: 'on', 7242: 'on' } });
  assert.equal(r.originates().length, 2);
  r = await run('patched', { joined: ['1000', '7242'], duty: { 1000: 'on', 7242: 'on' }, salesExtra: { 7242: { state: 'In a queue call' } } });
  assert.equal(r.originates().length, 1);
});

test('patched: a person who left (roster DELETE) is not dialled again', { skip }, async () => {
  const r = await run('patched', { joined: ['1000', '7242'], duty: { 1000: 'on', 7242: 'on' } }, 0);
  await r.w.roster.updateMany({ 'campaignDetail.campaignId': String(r.w.campaign._id) }, { $pull: { userDetail: { user_uuid: 'u-neel' } } });
  await quiet(() => r.tick());
  assert.equal(r.originates().length, 1);
});

test('patched: on a break in the portal -> not dialled', { skip }, async () => {
  const r = await run('patched', { joined: ['1000'], duty: { 1000: 'break' } });
  assert.equal(r.originates().length, 0);
});

test('patched: the roster cannot be read -> nothing is dialled (fail safe)', { skip }, async () => {
  const r = await run('patched', { joined: ['1000'], duty: { 1000: 'on' } }, 0);
  r.w.roster.failFind = new Error('not authorised on campaign_event_logs');
  const { lines } = await quiet(() => r.tick());
  assert.equal(r.originates().length, 0);
  assert.ok(lines.some((l) => /nobody is dialled/.test(l)));
});

test('patched: two Agent rows for one person on the campaign queue -> one line, not two', { skip }, async () => {
  const r = await run('patched', { mode: 'PREDICTIVE', joined: ['1000'], duty: { 1000: 'on' }, duplicateRowFor: '1000' });
  assert.equal(r.state.agents.length, 2, 'one seat each for 1000 and 7242');
  assert.equal(r.state.agents.filter((a) => a.duty === 'idle').length, 1);
  assert.equal(r.originates().length, 1, 'predictive below its agent floor paces one per idle agent');
});

test('patched: an Inbound campaign board is unchanged', { skip }, async () => {
  const r = await run('patched', { mode: 'INBOUND', joined: [], duty: {} });
  assert.equal(r.state.agents.filter((a) => a.duty === 'idle').length, 2);
  assert.equal(r.originates().length, 0);
});

test('patched bundle: Leave pulls the person from every roster row (updateMany)', { skip }, () => {
  const { patched } = bundles();
  const src = patched['./src/repositories/CampaignRepository.ts'];
  assert.match(src, /MCM_DIALER_READY_AGENTS_V1: a leave takes the person off every roster row[^\n]*\n\s*await CampaignEventLogModel\.updateMany\(\{ "campaignDetail\.campaignId"/);
});

test('the helper reads duty with the portal dutyOfRow (same answers as its local copy)', { skip }, () => {
  const Q = portalDutyClass(bundles().patched);
  const H = require(LOCAL_HELPER);
  const statuses = ['Available', 'available (on demand)', 'Available On Demand', 'On Break', 'onbreak', 'Logged Out', 'loggedout', 'logged off', 'In a queue call', 'On queue call', 'On call', 'Receiving', 'Idle', ''];
  const states = ['Waiting', 'Logged Out', 'In a queue call', 'Receiving', 'Idle', ''];
  for (const status of statuses) for (const state of states) assert.equal(H.localDutyOfRow({ status, state }), Q.dutyOfRow({ status, state }), `${status}/${state}`);
});

/* ── MCM_CAMPAIGN_DELIVERY_V1: the engine dials only for people the queue would ring ── */
const view = (states) => async (queueId) => ({
  queue: queueId,
  found: true,
  agents: Object.entries(states).map(([ext, why]) => ({ name: `${ext}@${DOMAIN}`, deliverable: why === '', state: why === '' ? 'available' : why, why })),
});

test('14 Oct: both joined and Ready, the queue would ring neither (1000 second ring, 7242 on a call) -> nothing is dialled', { skip }, async () => {
  const r = await run('patched', { joined: ['1000', '7242'], duty: { 1000: 'on', 7242: 'on' }, queueView: view({ 1000: 'not-in-first-ring', 7242: 'on-a-call' }) });
  assert.equal(r.originates().length, 0);
  assert.ok(r.lines.some((l) => /1000@.*the queue would not ring them first/.test(l)), 'the reason is logged');
});

test('delivery: the queue would ring 1000 only -> one lead, held for 1000', { skip }, async () => {
  const r = await run('patched', { joined: ['1000', '7242'], duty: { 1000: 'on', 7242: 'on' }, queueView: view({ 1000: '', 7242: 'on-a-call' }) }, 2);
  assert.equal(r.originates().length, 1);
  const holds = r.w.reservations.docs.filter((d) => d.expires_at > Date.now() / 1000);
  assert.deepEqual(holds.map((d) => d._id), [`1000@${DOMAIN}`]);
});

test('delivery: the queue would ring both -> two leads, as before', { skip }, async () => {
  const r = await run('patched', { joined: ['1000', '7242'], duty: { 1000: 'on', 7242: 'on' }, queueView: view({ 1000: '', 7242: '' }) });
  assert.equal(r.originates().length, 2);
});

test('delivery: the queue service is down -> nothing is dialled (the queue could not ring the lead either)', { skip }, async () => {
  const r = await run('patched', { joined: ['1000', '7242'], duty: { 1000: 'on', 7242: 'on' }, queueView: async () => ({ error: 'connect ECONNREFUSED 127.0.0.1:9006' }) });
  assert.equal(r.originates().length, 0);
  assert.ok(r.lines.some((l) => /queue service .*nobody is dialled for this tick/.test(l)));
});

test('delivery: a queue service without the endpoint (404) -> the rules as before', { skip }, async () => {
  const r = await run('patched', { joined: ['1000', '7242'], duty: { 1000: 'on', 7242: 'on' } });
  assert.equal(r.originates().length, 2);
});
