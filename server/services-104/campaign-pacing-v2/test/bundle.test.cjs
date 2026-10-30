'use strict';
/*
 * MCM_CAMPAIGN_PACING_V2 - campaign-api's REAL modules, run from a patched COPY
 * of the live bundle (never the bundle itself), with fake databases:
 *   - the campaign / template model keeps the three settings on save, and a
 *     save without them writes nothing new;
 *   - the calling-rules answer tells the website the server honours them;
 *   - the dialer engine and the agents' lead buffer sort by the lead order,
 *     and by exactly the old sort when none is set;
 *   - a predictive tick places the fixed ratio, or the adaptive one;
 * each compared with the unpatched original where the original is at hand.
 * Skipped when there is no campaign-api here.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { skip, appRequire, bundles, boot } = require('./bundle-loader.cjs');

const MODEL = './src/models/CampaignModel.ts';
const TEMPLATE = './src/models/CampaignTemplateModel.ts';
const JUR = './src/services/dialer/jurisdictions.ts';
const ENGINE = './src/services/dialer/DialerEngine.ts';
const STATE = './src/services/dialer/CampaignLiveState.ts';
const REPO = './src/repositories/CampaignRepository.ts';
const TODAY_SORT = { startExecutionDate: 1, createdAt: 1, _id: 1 };
const PACING = './src/services/dialer/pacing.ts';
const AREA = './src/services/dialer/areaCodeTimezone.ts';
/* Only these run for real; everything else (databases, redis, queues, NATS)
   is a do-nothing stand-in, so nothing here connects anywhere. */
const realSet = (...ids) => new Set(ids);
const MODEL_MODS = realSet(MODEL, TEMPLATE, './src/models/interfaces/ICampaign.ts');
const JUR_MODS = realSet(JUR, AREA);
const ENGINE_MODS = realSet(ENGINE, STATE, PACING, JUR, AREA);
const REPO_MODS = realSet(REPO, PACING, JUR, AREA, './src/models/interfaces/ICampaign.ts', './src/models/interfaces/ICampaignNumber.ts', './src/utils/HttpException.ts');

const noOriginal = () => (bundles().original ? false : 'the live bundle already carries the patch');

/* ── the model ─────────────────────────────────────────────────────────── */

const castSet = (schema, dialerSetting) => {
  const mongoose = appRequire('mongoose');
  const conn = mongoose.createConnection();
  const M = conn.model('c' + Math.random().toString(36).slice(2), schema);
  const q = M.findOneAndUpdate({}, { $set: { dialerSetting } });
  return q._castUpdate(q._update).$set.dialerSetting;
};

const NEW = { max_lines: 4, lead_order: 'newest', pacing_mode: 'fixed', reserve_agent_before_dial: false, junk: 1 };

test('campaign model: the three settings are kept on save (unknown keys still dropped)', { skip }, () => {
  const { CampaignSchema } = boot(bundles().patched, { real: MODEL_MODS })(MODEL);
  assert.deepEqual(castSet(CampaignSchema, NEW), { max_lines: 4, lead_order: 'newest', pacing_mode: 'fixed', reserve_agent_before_dial: false });
});

test('campaign model: a save without them writes no value for them (an existing campaign dials as before)', { skip }, () => {
  const { CampaignSchema } = boot(bundles().patched, { real: MODEL_MODS })(MODEL);
  assert.deepEqual(castSet(CampaignSchema, { max_lines: 4 }), { max_lines: 4 });
  const mongoose = appRequire('mongoose');
  const M = mongoose.createConnection().model('n' + Date.now(), CampaignSchema);
  const doc = new M({ name: 'x' }).toObject();
  for (const k of ['lead_order', 'pacing_mode', 'reserve_agent_before_dial']) assert.equal(k in (doc.dialerSetting || {}), false, k);
});

test('before the patch the model dropped all three - why the setting did nothing', { skip: skip || noOriginal() }, () => {
  const { CampaignSchema } = boot(bundles().original, { real: MODEL_MODS })(MODEL);
  assert.deepEqual(castSet(CampaignSchema, NEW), { max_lines: 4 });
});

test('template model keeps them too', { skip }, () => {
  const { CampaignTemplateSchema } = boot(bundles().patched, { real: MODEL_MODS })(TEMPLATE);
  const kept = castSet(CampaignTemplateSchema, NEW);
  assert.equal(kept.lead_order, 'newest');
  assert.equal(kept.pacing_mode, 'fixed');
  assert.equal(kept.reserve_agent_before_dial, false);
});

/* ── the calling rules answer ──────────────────────────────────────────── */

test('calling rules: dialerFeatures added, everything else as it was', { skip }, () => {
  const after = boot(bundles().patched, { real: JUR_MODS })(JUR).describeCallingRules('US');
  assert.equal(after.dialerFeatures.pacingV2, true);
  assert.deepEqual(after.dialerFeatures.leadOrders, ['oldest_due', 'newest', 'fewest_attempts']);
  if (bundles().original) {
    const before = boot(bundles().original, { real: JUR_MODS })(JUR).describeCallingRules('US');
    const { dialerFeatures, ...rest } = after;
    assert.deepEqual(rest, before);
  }
});

/* ── the dialer engine's lead pick ─────────────────────────────────────── */

const fakeLeads = (captured) => ({
  find(filter) {
    const chain = {
      sort(s) { captured.sort = s; return chain; },
      limit(n) { captured.limit = n; return chain; },
      skip() { return chain; },
      lean: async () => [],
    };
    captured.filter = filter;
    return chain;
  },
  updateOne: async () => ({ modifiedCount: 0 }),
});

const engineSort = async (mods, dialerSetting) => {
  const req = boot(mods, { real: ENGINE_MODS, externals: { [REPO]: { CampaignRepository: { numberIsOnDncList: async () => false } } } });
  const { DialerEngine } = req(ENGINE);
  const captured = {};
  DialerEngine.tenantModels = async () => ({ CampaignNumberModel: fakeLeads(captured) });
  await DialerEngine.claimLeads({ _id: '6ad0614a7e1b8fc902162b69', company_uuid: 'c', dialerSetting }, 2, null);
  return captured;
};

test('engine: no lead order (or an unknown one) -> the sort it always used', { skip }, async () => {
  for (const ds of [undefined, {}, { lead_order: 'highest_priority' }, { lead_order: 'oldest_due' }]) {
    const got = await engineSort(bundles().patched, ds);
    assert.deepEqual(got.sort, TODAY_SORT);
    assert.deepEqual(Object.keys(got.sort), Object.keys(TODAY_SORT));
    assert.equal(got.limit, 6);
  }
  if (bundles().original) assert.deepEqual((await engineSort(bundles().original, { lead_order: 'newest' })).sort, TODAY_SORT);
});

test('engine: newest / fewest attempts', { skip }, async () => {
  assert.deepEqual((await engineSort(bundles().patched, { lead_order: 'newest' })).sort, { createdAt: -1, _id: -1 });
  assert.deepEqual((await engineSort(bundles().patched, { lead_order: 'fewest_attempts' })).sort, { totalCallAttempts: 1, startExecutionDate: 1, createdAt: 1, _id: 1 });
});

test('engine: a lead booked for later is still held back, whatever the order', { skip }, async () => {
  const got = await engineSort(bundles().patched, { lead_order: 'newest' });
  const later = JSON.stringify(got.filter.$and[0]);
  assert.match(later, /startExecutionDate/);
  assert.match(later, /\$lte/);
});

/* ── an agent's lead buffer (Preview; Progressive taken by hand) ───────── */

const bufferSorts = async (mods, dialerSetting) => {
  const sorts = { candidates: [], reserved: [] };
  const leads = {
    updateMany: async () => ({}),
    countDocuments: async (filter) => (filter && typeof filter.reservedTo === 'string' ? 0 : 10),
    updateOne: async () => ({ modifiedCount: 1 }),
    find(filter) {
      const reserved = Boolean(filter && filter.reservedTo && typeof filter.reservedTo === 'string');
      const chain = {
        sort(s) { (reserved ? sorts.reserved : sorts.candidates).push(s); return chain; },
        skip() { return chain; },
        limit() { return chain; },
        lean: async () => [],
      };
      return chain;
    },
  };
  const mainDB = { models: { campaign: { findOne: () => ({ lean: async () => ({ _id: 'x' }) }) } } };
  const req = boot(mods, {
    real: REPO_MODS,
    externals: { './src/config/DatabaseManager.ts': { __esModule: true, default: { getInstance: () => ({ getMainDB: async () => mainDB }) } } },
  });
  const { CampaignRepository } = req(REPO);
  CampaignRepository.isAgentEligibleForRealtimeReservations = async () => true;
  CampaignRepository.getTenantDBFromUser = async () => ({ models: { campaign_number: leads } });
  CampaignRepository.getDncModel = async () => ({});
  CampaignRepository.getActiveRealtimeReservationAgentCount = async () => 1;
  CampaignRepository.explainEmptyPreviewPool = async () => 'empty';
  const user = { company_uuid: 'c', user_uuid: 'u', extension: '1000' };
  const body = { campaignId: '6ad0614a7e1b8fc902162b69' };
  await CampaignRepository.reserveRealtimeLeadBuffer(body, user, { dialMethod: 'PREVIEW', dialerSetting }, 3);
  await CampaignRepository.getReservedCampaignNumbersForUser(body, user, 1, dialerSetting);
  return sorts;
};

test('agent buffer: no lead order -> the two sorts it always used', { skip }, async () => {
  const got = await bufferSorts(bundles().patched, undefined);
  assert.ok(got.candidates.length >= 1, 'the reservation scan ran');
  for (const s of got.candidates) assert.deepEqual(Object.entries(s), Object.entries(TODAY_SORT));
  assert.deepEqual(got.reserved, [{ reservedAt: 1, _id: 1 }]);
  if (bundles().original) {
    const before = await bufferSorts(bundles().original, { lead_order: 'newest' });
    assert.deepEqual(before.candidates[0], TODAY_SORT);
    assert.deepEqual(before.reserved, [{ reservedAt: 1, _id: 1 }]);
  }
});

test('agent buffer: newest first - picked and handed out in that order', { skip }, async () => {
  const got = await bufferSorts(bundles().patched, { lead_order: 'newest' });
  assert.deepEqual(got.candidates[0], { createdAt: -1, _id: -1 });
  assert.deepEqual(Object.keys(got.reserved[0]), ['reservedAt', 'createdAt', '_id']);
});

/* ── a predictive tick ─────────────────────────────────────────────────── */

const tick = async (mods, { dialerSetting, counters = {}, agents = 2, active = agents, leadsDue = 50 }) => {
  const req = boot(mods, { real: ENGINE_MODS, externals: { [REPO]: { CampaignRepository: { numberIsOnDncList: async () => false } } } });
  const { DialerEngine } = req(ENGINE);
  const { CampaignLiveState } = req(STATE);
  const campaign = {
    _id: '6ad0614a7e1b8fc902162b69', name: 'Pacing test', company_uuid: 'c', campaignStatus: 'PROCESSING',
    dialMethod: 'PREDICTIVE', country: 'US',
    dialerSetting: { max_lines: 0, max_calls_per_agent: 2, target_abandon_rate: 3, min_agents_for_predictive: 5, dial_ahead: false, ...dialerSetting },
  };
  const state = new CampaignLiveState(campaign);
  state.campaign = campaign;
  Object.assign(state.counters, counters);
  state.leads = { ...state.leads, due: leadsDue, callbacks: 0 };
  state.leadsRefreshedAt = Date.now() + 60000;
  state.reservationSweptAt = Date.now() + 60000;
  const list = [];
  for (let i = 0; i < active; i += 1) list.push({ login: 'a' + i, duty: i < agents ? 'idle' : 'busy', reserved: false, since: i, freeInSec: null });
  DialerEngine.loadAgents = async () => list;
  let wanted = null;
  DialerEngine.claimLeads = async (_c, n) => { wanted = n; return []; };
  DialerEngine.originate = async () => true;
  DialerEngine.pauseForHours = async () => false;
  await DialerEngine.runCampaign(state);
  return { wanted, callsPerAgent: state.callsPerAgent, health: state.health.state, belowFloor: state.belowPredictiveFloor };
};

// connect rate 80% measured: adaptive works out about 1 call per agent.
const MEASURED = { dialed: 100, answeredLive: 80, abandoned: 0 };

test('adaptive (no setting): exactly what the unpatched engine places', { skip }, async () => {
  const a = await tick(bundles().patched, { dialerSetting: {}, counters: MEASURED, agents: 5 });
  // the engine's own sum: adjustment 0.8 + 0.05 (abandons well under the cap) / 0.8 answer rate
  assert.equal(a.callsPerAgent, 1.06);
  assert.equal(a.wanted, 5); // ceil(5 x 1.06) = 6, held to the 5-a-tick cap
  if (bundles().original) {
    for (const input of [
      { dialerSetting: {}, counters: MEASURED, agents: 5 },
      { dialerSetting: { pacing_mode: 'fixed' }, counters: MEASURED, agents: 5 }, // the old engine ignores it
      { dialerSetting: {}, counters: {}, agents: 2, active: 6 },
      { dialerSetting: {}, counters: {}, agents: 2, active: 2 },
    ]) {
      const before = await tick(bundles().original, input);
      const after = await tick(bundles().patched, { ...input, dialerSetting: input.dialerSetting.pacing_mode ? {} : input.dialerSetting });
      assert.deepEqual(after, before, JSON.stringify(input));
    }
  }
});

test('fixed: the set ratio for every free agent, whatever the answer rate', { skip }, async () => {
  const f = await tick(bundles().patched, { dialerSetting: { pacing_mode: 'fixed', max_calls_per_agent: 2 }, counters: MEASURED, agents: 2, active: 6 });
  assert.equal(f.callsPerAgent, 2);
  assert.equal(f.wanted, 4);
});

test('fixed: over the abandon cap -> one call per free agent', { skip }, async () => {
  const f = await tick(bundles().patched, { dialerSetting: { pacing_mode: 'fixed', max_calls_per_agent: 2 }, counters: { dialed: 100, answeredLive: 80, abandoned: 8 }, agents: 2, active: 6 });
  assert.equal(f.callsPerAgent, 1);
  assert.equal(f.wanted, 2);
});

test('fixed: no "agents needed before dialling ahead" floor; adaptive keeps it', { skip }, async () => {
  const fixed = await tick(bundles().patched, { dialerSetting: { pacing_mode: 'fixed', max_calls_per_agent: 2 }, agents: 2, active: 2 });
  assert.equal(fixed.wanted, 4);
  assert.equal(fixed.belowFloor, false);
  const adaptive = await tick(bundles().patched, { dialerSetting: {}, agents: 2, active: 2 });
  assert.equal(adaptive.wanted, 2); // below the floor of 5: one per free agent
  assert.equal(adaptive.belowFloor, true);
});

test('fixed: still bounded by the line ceiling', { skip }, async () => {
  const f = await tick(bundles().patched, { dialerSetting: { pacing_mode: 'fixed', max_calls_per_agent: 2, max_lines: 3 }, agents: 2, active: 6 });
  assert.equal(f.wanted, 3);
});

/* ── hold a free agent before each call ───────────────────────────────── */

test('hold switch: the engine already reads reserve_agent_before_dial (unset = on for Progressive, off for Predictive)', { skip }, () => {
  const pacing = boot(bundles().patched, { real: realSet(PACING) })(PACING);
  assert.equal(pacing.reserveAgentsEnabled('PROGRESSIVE', {}), true);
  assert.equal(pacing.reserveAgentsRequired('PROGRESSIVE', {}), true);
  assert.equal(pacing.reserveAgentsEnabled('PREDICTIVE', {}), false);
  assert.equal(pacing.reserveAgentsEnabled('PROGRESSIVE', { reserve_agent_before_dial: false }), false);
  assert.equal(pacing.reserveAgentsRequired('PROGRESSIVE', { reserve_agent_before_dial: false }), false);
  assert.equal(pacing.reserveAgentsEnabled('PREDICTIVE', { reserve_agent_before_dial: true }), true);
  assert.equal(pacing.reserveAgentsRequired('PREDICTIVE', { reserve_agent_before_dial: true }), false);
  assert.equal(pacing.reserveAgentsEnabled('PREVIEW', { reserve_agent_before_dial: true }), false);
});
