'use strict';
/*
 * MCM_CAMPAIGN_RULES_V1 - the real routes module (from a patched COPY of the
 * bundle) mounted on a real express app, the controllers this kit touches
 * real, everything else stubbed. Fake databases; nothing under /var/www is
 * written. Skipped without a bundle.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { skip, bundles, appRequire } = require('./bundle-loader.cjs');
const { USER, world, load } = require('./world.cjs');

const REAL = new Set([
  './src/routes/api.ts',
  './src/middleware/Auth.ts',
  './src/middleware/RequireAdmin.ts',
  './src/middleware/RequirePermission.ts',
  './src/middleware/Validator.ts',
  './src/constants/workdayPermissions.ts',
  './src/constants/ApiErrors.ts',
  './src/exceptions/HttpException.ts',
  './src/utils/HttpException.ts',
  './src/schemas/Dnc.ts',
  './src/schemas/Disposition.ts',
  './src/schemas/note.ts',
  './src/controllers/DncController.ts',
  './src/base/BaseController.ts',
  './src/base/ResponseModel.ts',
  './src/repositories/DncRepository.ts',
  './src/repositories/BaseTenantRepository.ts',
  './src/helpers/CommonHelper.ts',
]);

const serve = async (mods, w) => {
  const express = appRequire('express');
  const req = load(mods, w, { real: REAL });
  const { ApiRoute } = req('./src/routes/api.ts');
  const app = express();
  app.use(express.json());
  app.use(new ApiRoute().router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/v1/campaign/`;
  const call = async (route, body = {}, user = null, method = 'POST') => {
    const headers = { 'Content-Type': 'application/json' };
    if (user) {
      Object.assign(headers, {
        'x-db-name': user.connectionTenant,
        'x-user-company_uuid': user.company_uuid,
        'x-user-user_uuid': user.user_uuid,
        'x-user-role': user.role,
        'x-user-first_name': user.first_name,
        'x-user-last_name': user.last_name,
        'x-user-extension': user.extension,
      });
    }
    const res = await fetch(base + route, { method, headers, body: JSON.stringify(body) });
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, json };
  };
  return { call, close: () => new Promise((r) => server.close(r)) };
};

const ADMIN = { ...USER, role: 'ADMIN', user_uuid: 'u-admin', first_name: 'Olive', last_name: 'Owner' };
const MANAGER = { ...USER, role: 'MANAGER', user_uuid: 'u-mgr', first_name: 'Max', last_name: 'Manager' };
const OTHER_CO = { ...ADMIN, company_uuid: 'co-2', user_uuid: 'u-x', first_name: 'Xena', last_name: 'Else' };

const withEnv = async (fn) => {
  const prev = { url: process.env.DNC_URL, key: process.env.DNC_API_KEY };
  process.env.DNC_URL = 'https://ftc.invalid/';
  process.env.DNC_API_KEY = 'test';
  try {
    return await fn();
  } finally {
    if (prev.url === undefined) delete process.env.DNC_URL; else process.env.DNC_URL = prev.url;
    if (prev.key === undefined) delete process.env.DNC_API_KEY; else process.env.DNC_API_KEY = prev.key;
  }
};
const settle = () => new Promise((r) => setTimeout(r, 50));

test('dnc/sync-ftc: open to anyone today; now 401 without sign-in, 403 for an agent', { skip }, async () => {
  const { patched, original } = bundles();
  if (original) {
    const w0 = world();
    const s0 = await serve(original, w0);
    try {
      const r = await s0.call('dnc/sync-ftc', {});
      assert.notEqual(r.status, 401, 'today nothing asks who is calling');
      assert.notEqual(r.status, 404);
    } finally {
      await s0.close();
    }
  }
  const w = world();
  const s = await serve(patched, w);
  try {
    assert.equal((await s.call('dnc/sync-ftc', {})).status, 401);
    const agent = await s.call('dnc/sync-ftc', {}, USER);
    assert.equal(agent.status, 403);
    assert.match(agent.json.error.message, /owners and supervisors/);
    assert.equal(w.mainDB.colls.dnc_sync_log.docs.length, 0);
    assert.equal(w.ftc.asked.length, 0);
  } finally {
    await s.close();
  }
});

test('dnc/sync-ftc: an owner or supervisor runs it; last 7 days by default; each run is logged; one at a time', { skip }, async () => {
  const { patched } = bundles();
  const w = world({ ftcPages: [[{ attributes: { 'company-phone-number': '(415) 602-1234' } }, { attributes: { 'company-phone-number': '+44 20 7946 0000' } }]] });
  const s = await serve(patched, w);
  try {
    await withEnv(async () => {
      const r = await s.call('dnc/sync-ftc', { background: false }, ADMIN);
      assert.equal(r.status, 200);
      assert.equal(r.json.data.message, 'FTC DNC sync completed successfully');
      assert.equal(r.json.data.result.insertedPhones, 1, 'the +1 number only: US-only as before');
      const asked = w.ftc.asked[0];
      const from = new Date(JSON.parse(asked.created_date_from).replace(' ', 'T') + 'Z');
      const to = new Date(JSON.parse(asked.created_date_to).replace(' ', 'T') + 'Z');
      assert.ok(Math.abs((to - from) / 86400000 - 8) < 0.01, 'from 7 days ago 00:00 to today 23:59:59');
      const run = w.mainDB.colls.dnc_sync_log.docs[0];
      assert.equal(run.status, 'done');
      assert.equal(run.added, 1);
      assert.equal(run.by.name, 'Olive Owner');
      assert.ok(run.finishedAt instanceof Date);

      /* the default: in the background, answered at once */
      const bg = await s.call('dnc/sync-ftc', {}, MANAGER);
      assert.equal(bg.status, 200);
      assert.equal(bg.json.data.result.status, 'running');
      await settle();
      assert.equal(w.mainDB.colls.dnc_sync_log.docs[1].status, 'done');

      /* a run in progress: the next one is refused */
      w.mainDB.colls.dnc_sync_log.docs.push({ _id: 'busy', status: 'running', startedAt: new Date() });
      assert.equal((await s.call('dnc/sync-ftc', {}, ADMIN)).status, 409);
      w.mainDB.colls.dnc_sync_log.docs.pop();

      /* one date alone is refused; an explicit window is used as sent */
      assert.equal((await s.call('dnc/sync-ftc', { createdDateFrom: '2026-10-01' }, ADMIN)).status, 422);
      const n = w.ftc.asked.length;
      await s.call('dnc/sync-ftc', { createdDateFrom: '2026-10-01', createdDateTo: '2026-10-05', background: false }, ADMIN);
      assert.equal(w.ftc.asked[n].created_date_from, '"2026-10-01"');
    });
  } finally {
    await s.close();
  }
});

test('new routes answer 401 (not 404) without sign-in; removal log and stats are company-scoped', { skip }, async () => {
  const { patched } = bundles();
  const w = world();
  const day = 86400000;
  w.mainDB.colls.dnc_number.docs.push(
    { _id: 'a', company_uuid: 'co-1', phone: '+14156021234', origin: 'agent', createdAt: new Date(Date.now() - day), expiresAt: new Date(Date.now() + 10 * day) },
    { _id: 'b', company_uuid: 'co-1', phone: '+14156021299', origin: 'manual', createdAt: new Date(Date.now() - 2 * day) },
    { _id: 'c', company_uuid: 'co-1', phone: '+14156025678', origin: 'upload', createdAt: new Date(Date.now() - 20 * day), expiresAt: new Date(Date.now() - day) },
    { _id: 'd', company_uuid: 'co-2', phone: '+12125551234', origin: 'agent', createdAt: new Date() },
    { _id: 'e', company_uuid: null, phone: '+12125550000', origin: 'registry', createdAt: new Date() },
  );
  w.mainDB.colls.dnc_removal_log.docs.push(
    { _id: 'r1', company_uuid: 'co-1', phone: '+14150000001', removedByName: 'Ann Agent', reason: 'asked', removedAt: new Date(Date.now() - 1000) },
    { _id: 'r2', company_uuid: 'co-2', phone: '+14150000002', removedByName: 'Xena Else', reason: 'secret', removedAt: new Date() },
  );
  w.mainDB.colls.dnc_sync_log.docs.push({ _id: 's1', status: 'done', startedAt: new Date(Date.now() - 3600000), finishedAt: new Date(), added: 12, error: null, by: { name: 'Xena Else', company_uuid: 'co-2' } });
  const s = await serve(patched, w);
  try {
    for (const r of ['dnc/removal-log/list', 'dnc/stats', 'dnc/sync-ftc']) assert.equal((await s.call(r, {})).status, 401, r);
    const log = await s.call('dnc/removal-log/list', { page: 1, limit: 10 }, USER);
    assert.equal(log.status, 200);
    assert.deepEqual(log.json.data.result.rows.map((x) => x._id), ['r1']);
    assert.equal(log.json.data.result.total, 1);
    assert.equal('company_uuid' in log.json.data.result.rows[0], false);
    const st = await s.call('dnc/stats', {}, USER);
    assert.equal(st.status, 200);
    const r = st.json.data.result;
    assert.deepEqual([r.total, r.active, r.addedThisWeek, r.addedThisWeekByAgents, r.expiringIn30Days], [3, 2, 2, 1, 1]);
    assert.equal(r.lastRegistrySync.added, 12);
    assert.equal(r.lastRegistrySync.by, null, 'who ran it is not shown to another company');
    const st2 = await s.call('dnc/stats', {}, OTHER_CO);
    assert.equal(st2.json.data.result.lastRegistrySync.by, 'Xena Else');
  } finally {
    await s.close();
  }
});

test('dnc/add and dnc/remove through the real routes: the website\'s fields are accepted and kept', { skip }, async () => {
  const { patched } = bundles();
  const w = world();
  const s = await serve(patched, w);
  try {
    const until = new Date(Date.now() + 7 * 86400000).toISOString();
    const add = await s.call('dnc/add', { name: 'Pat', phone: '+14156021234', expires_at: until, reason: 'Asked on the call', origin: 'agent' }, USER);
    assert.equal(add.status, 200, JSON.stringify(add.json));
    const row = w.mainDB.colls.dnc_number.docs[0];
    assert.deepEqual([row.origin, row.reason, new Date(row.expiresAt).toISOString(), row.createdByName], ['agent', 'Asked on the call', until, 'Ann Agent']);
    assert.equal((await s.call('dnc/add', { name: 'Kim', phone: '+14156025678', origin: 'outcome' }, USER)).status, 422);
    const plain = await s.call('dnc/add', { name: 'Sam', phone: '+14156021299' }, USER);
    assert.equal(plain.status, 200);
    const rm = await s.call('dnc/remove', { dncId: String(row._id), reason: 'Opted back in' }, USER, 'DELETE');
    assert.equal(rm.status, 200, JSON.stringify(rm.json));
    assert.equal(w.mainDB.colls.dnc_removal_log.docs[0].reason, 'Opted back in');
    const list = await s.call('dnc/list', { page: 1, limit: 25, origin: 'manual', expiringWithinDays: 30 }, USER);
    assert.equal(list.status, 200);
  } finally {
    await s.close();
  }
});
