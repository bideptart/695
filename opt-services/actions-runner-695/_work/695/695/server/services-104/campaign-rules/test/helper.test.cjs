'use strict';
/* MCM_CAMPAIGN_RULES_V1 - the helper's own rules, no bundle needed (runs anywhere),
 * plus the gateway patch on a temp copy of default-api's router when present. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const rules = require('../mcm-campaign-rules.cjs');
const { makeDb } = require('./fake-db.cjs');

test('normalizeOutcome: the editor names, flat names, units and defaults', () => {
  assert.equal(rules.normalizeOutcome({ dispositionType: 'AGENT', disposition: { name: 'x' } }), undefined, 'no rules sent: nothing to store');
  assert.deepEqual(rules.normalizeOutcome({ outcome: { endsLead: true, retryAfter: { period: 2.7, unit: 'hr' } } }), {
    endsLead: true, stopNumber: false, addsToDnc: false, schedulesCallback: false, retryAfter: { period: 2, unit: 'HOUR' }, rightParty: false, noteRequired: false, countsAs: 'NEUTRAL',
  });
  assert.deepEqual(rules.normalizeOutcome({ retryPeriod: '30', retryUnit: 'min' }).retryAfter, { period: 30, unit: 'MIN' });
  assert.deepEqual(rules.normalizeOutcome({ outcome: { retryAfter: { period: 3, unit: 'DAY' } } }).retryAfter, { period: 3, unit: 'DAY' });
  assert.equal(rules.normalizeOutcome({ outcome: { retryAfter: null } }).retryAfter, null);
  assert.equal(rules.normalizeOutcome({ outcome: {}, retryPeriod: '' }).retryAfter, null, 'blank = the campaign\'s own retry rules');
  assert.equal(rules.normalizeOutcome({ outcome: { countsAs: 'success' } }).countsAs, 'SUCCESS');
  assert.equal(rules.normalizeOutcome({ outcome: { countsAs: 'odd' } }).countsAs, 'NEUTRAL');
  assert.equal(rules.normalizeOutcome({ outcome: { retryAfter: { period: 99999, unit: 'min' } } }).retryAfter.period, 10000);
  assert.deepEqual(rules.dispositionSetFields({ disposition: { name: 'x' } }), {});
});

test('dncAddFields and dncListFilters', () => {
  const user = { first_name: 'Ann', last_name: 'Agent', connectionTenant: 'mcm_t' };
  assert.deepEqual(rules.dncAddFields({}, user), { origin: 'manual', createdByName: 'Ann Agent' });
  assert.equal(rules.dncAddFields({ origin: 'AGENT' }, user).origin, 'agent');
  assert.equal(rules.dncAddFields({ origin: 'nonsense' }, user).origin, 'manual');
  const f = rules.dncAddFields({ expires_at: new Date(Date.now() + 86400000).toISOString(), reason: '  why  ' }, user);
  assert.equal(f.reason, 'why');
  assert.equal(f.expiryTenant, 'mcm_t');
  assert.throws(() => rules.dncAddFields({ expiresAt: 'tomorrow-ish' }, user), (e) => e.status === 422);
  assert.throws(() => rules.dncAddFields({ expiresAt: new Date(Date.now() - 1).toISOString() }, user), /future/);
  const m = { $and: [] };
  rules.dncListFilters({ origin: 'Upload', expiringWithinDays: 30 }, m);
  assert.deepEqual(m.$and[0], { origin: 'upload' });
  assert.ok(m.$and[1].expiresAt.$gt instanceof Date);
  const none = { $and: [] };
  rules.dncListFilters({}, none);
  assert.deepEqual(none.$and, []);
  const a = rules.activeDncFilter(new Date(0));
  assert.deepEqual(a, { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date(0) } }] });
});

test('afterNoteSave never throws, even when every database call fails', async () => {
  const boom = () => { throw new Error('down'); };
  const ctx = { rule: { id: 'x', name: 'Do not call', outcome: rules.normalizeOutcome({ outcome: { endsLead: true, addsToDnc: true } }) } };
  const tenantDB = { models: { campaign_number: { findOne: boom, updateMany: boom, updateOne: boom } } };
  const orig = console.error;
  console.error = () => {};
  try {
    const applied = await rules.afterNoteSave(ctx, { campaignNumberId: '6b0000000000000000000001', contactPhone: '+14155550101' }, { company_uuid: 'c' }, { tenantDB, DncRepository: () => ({ addNumberToDnc: boom }) });
    assert.deepEqual(applied, []);
  } finally {
    console.error = orig;
  }
  assert.deepEqual(await rules.afterNoteSave(null, {}, {}, {}), []);
});

test('expiry sweep: a lapsed entry stops flagging the leads and the contact, unless another entry still blocks the number', async () => {
  const main = makeDb(['dnc_number']);
  const tenant = makeDb(['campaign_number', 'contact']);
  const day = 86400000;
  main.colls.dnc_number.docs.push(
    { _id: 'lapsed', company_uuid: 'co-1', phone: '+14156021234', expiresAt: new Date(Date.now() - day), expiryTenant: 'mcm_t' },
    { _id: 'lapsed2', company_uuid: 'co-1', phone: '+14156021299', expiresAt: new Date(Date.now() - day), expiryTenant: 'mcm_t' },
    { _id: 'global', company_uuid: null, phone: '+14156021299' },
    { _id: 'ahead', company_uuid: 'co-1', phone: '+14156025678', expiresAt: new Date(Date.now() + day), expiryTenant: 'mcm_t' },
  );
  tenant.colls.campaign_number.docs.push(
    { _id: 'L1', company_uuid: 'co-1', contactNumber: '+14156021234', isDnc: true },
    { _id: 'L2', company_uuid: 'co-1', contactNumber: '+14156021299', isDnc: true },
  );
  tenant.colls.contact.docs.push({ _id: 'K1', companyId: 'co-1', contact: { phone: '+14156021234' }, flags: { is_dnc: true } });
  const synced = [];
  const repo = {
    syncCampaignNumberDncStatus: async (key, isDnc, user) => {
      synced.push([key, isDnc, user.connectionTenant]);
      await tenant.models.campaign_number.updateMany({ company_uuid: user.company_uuid, contactNumber: { $regex: new RegExp(`${key}$`) } }, { $set: { isDnc } });
    },
  };
  const orig = console.log;
  console.log = () => {};
  try {
    const n = await rules.sweepExpired({ getMainDB: async () => main, getTenantDB: async () => tenant, DncRepository: () => repo });
    assert.equal(n, 2);
  } finally {
    console.log = orig;
  }
  assert.deepEqual(synced, [['4156021234', false, 'mcm_t']]);
  assert.equal(tenant.colls.campaign_number.docs[0].isDnc, false);
  assert.equal(tenant.colls.campaign_number.docs[1].isDnc, true, 'the registry still blocks this one');
  assert.equal(tenant.colls.contact.docs[0].flags.is_dnc, false);
  assert.equal(main.colls.dnc_number.docs.find((d) => d._id === 'lapsed').expiryCleared, true);
  assert.equal(main.colls.dnc_number.docs.find((d) => d._id === 'ahead').expiryCleared, undefined);
  /* nothing is done twice */
  assert.equal(await rules.sweepExpired({ getMainDB: async () => main, getTenantDB: async () => tenant, DncRepository: () => repo }), 0);
});

const GW = '/var/www/prod/default-api/dist/routers/campaignRoute.js';
test('gateway: forwards the three routes, parses, and reverts to the identical file', { skip: fs.existsSync(GW) ? false : 'no default-api here' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-rules-gw-'));
  const copy = path.join(dir, 'campaignRoute.js');
  fs.copyFileSync(GW, copy);
  const original = fs.readFileSync(copy, 'utf8');
  const patcher = path.join(__dirname, '..', 'patch_gateway.py');
  if (original.includes('MCM_CAMPAIGN_RULES_V1')) {
    execFileSync('python3', [patcher, copy, '--revert']);
    assert.equal(fs.readFileSync(copy, 'utf8').includes('MCM_CAMPAIGN_RULES_V1'), false);
    return;
  }
  execFileSync('python3', [patcher, copy, '--apply']);
  const patched = fs.readFileSync(copy, 'utf8');
  for (const r of ['dnc/removal-log/list', 'dnc/stats', 'dnc/sync-ftc']) assert.ok(patched.includes(`"${r}"`), r);
  assert.ok(patched.indexOf('MCM_CAMPAIGN_RULES_V1') < patched.indexOf('exports.default = campaignRoute;'));
  execFileSync('node', ['--check', copy]);
  execFileSync('python3', [patcher, copy, '--revert']);
  assert.equal(fs.readFileSync(copy, 'utf8'), original);
});
