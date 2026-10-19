'use strict';
/*
 * MCM_CAMPAIGN_TEAM_LEADS_V1 - the real routes module (from a patched COPY of
 * the bundle) on a real express app: Auth, the role mapping, CampaignRepository
 * (do-not-call check, Preview hold length) and the compliance report are the
 * bundle's own code; fake databases. Nothing under /var/www is written.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { skip, bundles, appRequire } = require('./bundle-loader.cjs');
const { OID, DOMAIN, ANN, BOB, CAROL, SUP, OWNER, AGENT_ANN, AGENT_CAROL, OTHER_CO, world, load, writes } = require('./world.cjs');
const H = require('../mcm-campaign-team-leads.cjs');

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
  './src/schemas/Compliance.ts',
  './src/schemas/Dnc.ts',
  './src/schemas/Lead.ts',
  './src/schemas/Campaign.ts',
  './src/controllers/CallStatisticsController.ts',
  './src/repositories/ComplianceRepository.ts',
  './src/repositories/CampaignRepository.ts',
  './src/repositories/BaseTenantRepository.ts',
  './src/helpers/CommonHelper.ts',
  './src/base/BaseController.ts',
  './src/base/ResponseModel.ts',
  './src/models/interfaces/ICampaign.ts',
  './src/models/interfaces/ICampaignNumber.ts',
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
  const call = async (route, body = {}, user = null) => {
    const headers = { 'Content-Type': 'application/json' };
    if (user) {
      Object.assign(headers, {
        'x-db-name': user.connectionTenant,
        'x-user-company_uuid': user.company_uuid,
        'x-user-user_uuid': user.user_uuid,
        'x-user-role': user.role,
        'x-user-first_name': user.first_name,
        'x-user-last_name': user.last_name,
        'x-user-extension': user.extension || '',
        'x-user-domain': user.domain || '',
      });
    }
    const res = await fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, json, result: json && json.data ? json.data.result : null };
  };
  return { call, close: () => new Promise((r) => server.close(r)) };
};

const withServer = async (w, fn) => {
  H._reset();
  const s = await serve(bundles().patched, w);
  try {
    return await fn(s);
  } finally {
    await s.close();
  }
};
const leadOf = (w, id) => w.tenantDB.colls.campaign_number.docs.find((d) => String(d._id) === id);
const campaignOf = (w, id) => w.mainDB.colls.campaign.docs.find((d) => String(d._id) === id);
const queueOf = (w, id) => w.mainDB.colls.queues.docs.find((d) => String(d._id) === id);
const NEW_ROUTES = ['members/update', 'members/move', 'members/join-self', 'lead/reset-attempts', 'lead/assign', 'lead/callback', 'lead/call-now', 'lead/campaign-state', 'import/list', 'dnc/prevented-today'];

test('every new route: 401 without sign-in; 403 for an agent except lead/campaign-state', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    for (const r of NEW_ROUTES) assert.equal((await s.call(r, {})).status, 401, r);
    for (const r of NEW_ROUTES.filter((x) => x !== 'lead/campaign-state')) {
      const res = await s.call(r, { campaignId: OID.preview }, AGENT_ANN);
      assert.equal(res.status, 403, r);
      assert.match(res.json.error.message, /owners and supervisors/);
    }
    assert.equal((await s.call('lead/campaign-state', { contactIds: [OID.c1] }, AGENT_ANN)).status, 200);
    /* nothing was written by any refused call */
    assert.equal(writes(w.mainDB.colls.campaign).length, 0);
    assert.equal(writes(w.tenantDB.colls.campaign_number).length, 0);
  });
});

test('members/update add: campaign, queue, one Agent and one Tier row shaped as campaignUpsert builds them; nobody else touched', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    const before = w.mainDB.colls.Agent.docs.map((a) => ({ ...a }));
    const r = await s.call('members/update', { campaignId: OID.preview, add: [{ ...CAROL, extra: 'kept out' }] }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.result.added.map((a) => a.user_uuid), ['u-carol']);
    assert.equal(r.result.notified, false);
    const c = campaignOf(w, OID.preview);
    assert.deepEqual(c.members.map((m) => m.user_uuid), ['u-ann', 'u-bob', 'u-carol']);
    assert.equal('extra' in c.members[2], false);
    assert.deepEqual(queueOf(w, OID.qPreview).members.map((m) => m.user_uuid), ['u-ann', 'u-bob', 'u-carol']);
    const row = w.mainDB.colls.Agent.docs.find((a) => a.name === '1003@' + DOMAIN && String(a.queue_uuid) === OID.qPreview);
    assert.ok(row, 'agent row inserted');
    assert.equal(row.type, 'callback');
    assert.equal(row.contact, `user/1003_web@${DOMAIN}`);
    assert.equal(row.user_detail.user_uuid, 'u-carol');
    /* Carol is on a break in her other queue, so the new seat is not "on duty" */
    assert.equal(row.status, 'On Break');
    assert.deepEqual(row.break_reason, { id: 'training', name: 'Training' });
    const tier = w.mainDB.colls.Tier.docs.find((t) => t.agent === '1003@' + DOMAIN);
    assert.deepEqual([tier.queue, tier.level], ['5001@' + DOMAIN, 2]);
    /* the other seats were not deleted and re-made (campaign/upsert would have) */
    assert.equal(w.mainDB.colls.Agent.calls.filter((x) => x.op === 'deleteMany').length, 0);
    for (const a of before) assert.deepEqual(w.mainDB.colls.Agent.docs.find((d) => d._id === a._id), a);
    /* no lead was touched: no re-assignment */
    assert.equal(writes(w.tenantDB.colls.campaign_number).length, 0);
    /* adding again is a no-op */
    const again = await s.call('members/update', { campaignId: OID.preview, add: [CAROL] }, SUP);
    assert.deepEqual(again.result.skipped, [{ user_uuid: 'u-carol', reason: 'already on the team' }]);
    assert.equal(w.mainDB.colls.Agent.docs.filter((a) => a.name === '1003@' + DOMAIN && String(a.queue_uuid) === OID.qPreview).length, 1);
  });
});

test('members/update add: somebody with no duty rows gets the schema default (Available), as campaignUpsert gives', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    const dan = { user_uuid: 'u-dan', first_name: 'Dan', extension: '1004' };
    const r = await s.call('members/update', { campaignId: OID.preview, add: [dan] }, OWNER);
    assert.equal(r.status, 200);
    const row = w.mainDB.colls.Agent.docs.find((a) => a.name === '1004@' + DOMAIN);
    assert.equal('status' in row, false, 'no status written: the model default applies (Available / Waiting)');
    assert.equal(r.result.added[0].queue.agentAdded, true);
  });
});

test('members/update remove: seat gone, holds back to the pool, stale call lead back to SCHEDULED, live call kept, callbacks to the team, roster pulled', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    const r = await s.call('members/update', { campaignId: OID.preview, remove: ['u-bob'] }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const out = r.result.removed[0];
    assert.equal(out.user_uuid, 'u-bob');
    assert.deepEqual([out.releasedHolds, out.releasedStale, out.keptInCall, out.callbacksReturned], [1, 1, 1, 1]);
    assert.deepEqual(campaignOf(w, OID.preview).members.map((m) => m.user_uuid), ['u-ann']);
    assert.deepEqual(queueOf(w, OID.qPreview).members.map((m) => m.user_uuid), ['u-ann']);
    assert.equal(w.mainDB.colls.Agent.docs.some((a) => a._id === 'a-bob-1'), false);
    assert.equal(w.mainDB.colls.Tier.docs.some((t) => t._id === 't-bob-1'), false);
    assert.ok(w.mainDB.colls.Agent.docs.some((a) => a._id === 'a-ann-1'), 'Ann keeps her seat');
    const L2 = leadOf(w, OID.L2);
    assert.deepEqual([L2.reservedTo, L2.requestStatus], [null, 'SCHEDULED']);
    const L3 = leadOf(w, OID.L3);
    assert.deepEqual([L3.reservedTo, L3.requestStatus, L3.startExecutionDate], [null, 'SCHEDULED', null]);
    const L4 = leadOf(w, OID.L4);
    assert.deepEqual([L4.reservedTo, L4.requestStatus], ['u-bob', 'IN_PROCESS'], 'a call in progress is left alone');
    const L5 = leadOf(w, OID.L5);
    assert.equal(L5.ownerExtension, null);
    assert.equal(L5.callbackLastChange.action, 'returned');
    assert.deepEqual(w.mainDB.colls.campaign_event_logs.docs[0].userDetail, [{ user_uuid: 'u-ann' }]);
    assert.ok(w.published.some((p) => p.payload && p.payload.emitter === 'campaign-global-event-logs'), 'screens told');
    const gone = await s.call('members/update', { campaignId: OID.preview, remove: ['u-bob'] }, SUP);
    assert.deepEqual(gone.result.skipped, [{ user_uuid: 'u-bob', reason: 'not on the team' }]);
  });
});

test('members/update: a failure part-way undoes that person\'s steps', { skip }, async () => {
  const w = world();
  const err = new Error('tier write refused');
  w.mainDB.colls.Tier.fail.create = err;
  await withServer(w, async (s) => {
    const r = await s.call('members/update', { campaignId: OID.preview, add: [CAROL] }, SUP);
    assert.equal(r.status, 500);
    assert.match(r.json.error.message, /The team was not changed: tier write refused/);
    assert.deepEqual(campaignOf(w, OID.preview).members.map((m) => m.user_uuid), ['u-ann', 'u-bob']);
    assert.deepEqual(queueOf(w, OID.qPreview).members.map((m) => m.user_uuid), ['u-ann', 'u-bob']);
    assert.equal(w.mainDB.colls.Agent.docs.some((a) => a.name === '1003@' + DOMAIN && String(a.queue_uuid) === OID.qPreview), false);
  });
});

test('members/update: validation, company scope, PROCESSING allowed', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    assert.equal((await s.call('members/update', { campaignId: OID.preview }, SUP)).status, 422);
    assert.equal((await s.call('members/update', { campaignId: 'nope', add: [CAROL] }, SUP)).status, 422);
    assert.equal((await s.call('members/update', { campaignId: OID.other, add: [CAROL] }, SUP)).status, 404, "another company's campaign");
    assert.equal((await s.call('members/update', { campaignId: OID.preview, add: [{ user_uuid: 'u-z' }] }, SUP)).status, 422, 'no extension');
    assert.equal((await s.call('members/update', { campaignId: OID.preview, add: [{ ...CAROL, company_uuid: 'co-2' }] }, SUP)).status, 403);
    assert.equal((await s.call('members/update', { campaignId: OID.preview, add: [CAROL], remove: ['u-carol'] }, SUP)).status, 422);
    assert.equal(campaignOf(w, OID.preview).campaignStatus, 'PROCESSING');
    assert.equal((await s.call('members/update', { campaignId: OID.preview, add: [CAROL] }, SUP)).status, 200);
  });
});

test('members/move: off one team and onto another; join-self adds the caller', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    const r = await s.call('members/move', { fromCampaignId: OID.preview, toCampaignId: OID.pred, user_uuid: 'u-bob' }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(campaignOf(w, OID.preview).members.map((m) => m.user_uuid), ['u-ann']);
    assert.deepEqual(campaignOf(w, OID.pred).members.map((m) => m.user_uuid), ['u-ann', 'u-bob']);
    assert.ok(w.mainDB.colls.Agent.docs.some((a) => a.name === '1002@' + DOMAIN && String(a.queue_uuid) === OID.qPred));
    assert.equal((await s.call('members/move', { fromCampaignId: OID.preview, toCampaignId: OID.pred, user_uuid: 'u-nobody' }, SUP)).status, 422);
    assert.equal((await s.call('members/move', { fromCampaignId: OID.preview, toCampaignId: OID.preview, user_uuid: 'u-ann' }, SUP)).status, 422);

    const j = await s.call('members/join-self', { campaignId: OID.preview }, SUP);
    assert.equal(j.status, 200);
    assert.ok(campaignOf(w, OID.preview).members.some((m) => m.user_uuid === 'u-sup' && m.extension === '1009'));
    assert.ok(w.mainDB.colls.Agent.docs.some((a) => a.name === '1009@' + DOMAIN));
    assert.equal((await s.call('members/join-self', { campaignId: OID.preview }, { ...SUP, user_uuid: 'u-noext', extension: '' })).status, 422);
  });
});

test('members/move: when taking them off the first team fails, the second team is put back', { skip }, async () => {
  const w = world();
  w.mainDB.colls.Agent.fail.deleteMany = new Error('agents locked');
  await withServer(w, async (s) => {
    const r = await s.call('members/move', { fromCampaignId: OID.preview, toCampaignId: OID.pred, user_uuid: 'u-bob' }, SUP);
    assert.equal(r.status, 500);
    delete w.mainDB.colls.Agent.fail.deleteMany;
    assert.deepEqual(campaignOf(w, OID.preview).members.map((m) => m.user_uuid), ['u-ann', 'u-bob'], 'still on the first team');
    assert.deepEqual(campaignOf(w, OID.pred).members.map((m) => m.user_uuid), ['u-ann'], 'taken back off the second');
  });
});

test('lead/reset-attempts: attempts back to the campaign maximum; DNC, live calls, held and completed campaigns skipped', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    const r = await s.call('lead/reset-attempts', { campaignId: OID.preview, contactIds: [OID.c1, OID.c2, OID.c3, OID.c5, OID.c6] }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const L1 = leadOf(w, OID.L1);
    assert.deepEqual([L1.requestStatus, L1.remainingCallAttempts, L1.systemDisposition, L1.startExecutionDate, L1.totalCallAttempts], ['SCHEDULED', 3, null, null, 3]);
    const L5 = leadOf(w, OID.L5);
    assert.equal(L5.requestStatus, 'CALLBACK_SCHEDULED', 'a booked callback keeps its time');
    assert.equal(L5.remainingCallAttempts, 3);
    const reasons = Object.fromEntries(r.result.skipped.map((x) => [x.id, x.reason]));
    assert.equal(reasons[OID.L2], 'on_screen');
    assert.equal(reasons[OID.L3], 'in_call');
    assert.equal(reasons[OID.L6], 'dnc', 'the do-not-call list is checked live');
    assert.equal(leadOf(w, OID.L6).isDnc, true);
    assert.equal(r.result.reset, 3, 'L1, L1b, L5');
    /* no campaign: every campaign of the contact; the completed one is skipped; ERROR parks are reset */
    const all = await s.call('lead/reset-attempts', { phones: ['(415) 555-0101', '+1 415 555 0202'] }, OWNER);
    const byId = Object.fromEntries(all.result.skipped.map((x) => [x.id, x.reason]));
    assert.equal(byId[OID.D1], 'campaign_completed');
    const P2 = leadOf(w, OID.P2);
    assert.deepEqual([P2.requestStatus, P2.unreachedAttempts, P2.dialerUnreachedReason], ['ERROR', 11, 'parked'], 'P2: consent required, none on file');
    assert.equal(byId[OID.P2], 'no_consent');
    assert.equal((await s.call('lead/reset-attempts', {}, SUP)).status, 422);
    assert.equal((await s.call('lead/reset-attempts', { campaignId: OID.other, contactIds: [OID.c1] }, SUP)).status, 404);
  });
});

test('lead/assign: owner extension set for team members only; closed leads skipped', { skip }, async () => {
  const w = world({ preview: { agentOwnedRecords: true } });
  await withServer(w, async (s) => {
    const r = await s.call('lead/assign', { campaignId: OID.preview, contactIds: [OID.c1, OID.c6, OID.c2], user_uuid: 'u-ann' }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(leadOf(w, OID.L1).ownerExtension, null, 'attempts used up: closed');
    assert.equal(leadOf(w, OID.L1b).ownerExtension, '1001');
    assert.equal(leadOf(w, OID.L2).ownerExtension, '1001');
    assert.equal(leadOf(w, OID.L6).ownerExtension, null);
    assert.deepEqual(r.result.skipped.map((x) => [x.id, x.reason]).sort(), [[OID.L1, 'closed'], [OID.L6, 'closed']]);
    assert.equal(r.result.assigned, 2);
    assert.equal(r.result.honoured, true);
    assert.equal((await s.call('lead/assign', { campaignId: OID.preview, contactIds: [OID.c1], user_uuid: 'u-carol' }, SUP)).status, 422);
    assert.equal((await s.call('lead/assign', { campaignId: OID.preview, contactIds: [OID.c1], extension: '1002' }, SUP)).status, 200);
    assert.equal(leadOf(w, OID.L1b).ownerExtension, '1002');
    const cleared = await s.call('lead/assign', { campaignId: OID.preview, contactIds: [OID.c1], clear: true }, SUP);
    assert.equal(cleared.result.owner, null);
    assert.equal(leadOf(w, OID.L1b).ownerExtension, null);
  });
});

test('lead/callback: books CALLBACK_SCHEDULED like notes-disposition/save, no call needed; the callbacks list can read it', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    const at = new Date(Date.now() + 2 * 3600000).toISOString();
    const r = await s.call('lead/callback', { campaignId: OID.preview, contactId: OID.c1, at, owner: 'ME' }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const L1b = leadOf(w, OID.L1b);
    assert.equal(r.result.campaignNumberId, OID.L1b, 'the open number of the contact');
    assert.deepEqual([L1b.requestStatus, new Date(L1b.startExecutionDate).toISOString(), L1b.ownerExtension], ['CALLBACK_SCHEDULED', at, '1009']);
    assert.equal(L1b.callbackLastChange.action, 'booked');
    assert.match(L1b.notes[0].note, /Callback booked by Sue Super/);
    const anyone = await s.call('lead/callback', { campaignId: OID.preview, campaignNumberId: OID.L1, at, owner: 'ANYONE' }, SUP);
    assert.equal(anyone.status, 200);
    const L1 = leadOf(w, OID.L1);
    assert.deepEqual([L1.requestStatus, L1.ownerExtension, L1.remainingCallAttempts], ['CALLBACK_SCHEDULED', null, 1], 'a closed lead gets one attempt back');
    assert.equal((await s.call('lead/callback', { campaignId: OID.preview, contactId: OID.c2, at, owner: 'ME' }, SUP)).status, 409, 'on Bob\'s screen');
    assert.equal((await s.call('lead/callback', { campaignId: OID.preview, contactId: OID.c3, at }, SUP)).status, 409, 'in a call');
    assert.equal((await s.call('lead/callback', { campaignId: OID.preview, contactId: OID.c6, at }, SUP)).json.error.code, 'LEAD_DNC');
    assert.equal((await s.call('lead/callback', { campaignId: OID.preview, contactId: OID.c1, at: 'soon' }, SUP)).status, 422);
    assert.equal((await s.call('lead/callback', { campaignId: OID.preview, contactId: OID.c1, at: new Date(Date.now() - 3600000).toISOString() }, SUP)).status, 422);
    assert.equal((await s.call('lead/callback', { campaignId: OID.done, contactId: OID.c1, at }, SUP)).status, 409);
  });
});

test('lead/call-now: holds the lead for the caller the way the Preview hand-out does and returns the card rows', { skip }, async () => {
  const w = world();
  w.tenantDB.colls.campaign_number.docs.push(
    { ...w.tenantDB.colls.campaign_number.docs.find((d) => d._id === OID.L1b), _id: '6b00000000000000000000aa', contactId: '6d00000000000000000000aa', reservedTo: 'u-sup', reservedAt: new Date(Date.now() - 5000), reservationExpiresAt: new Date(Date.now() + 60000) },
  );
  await withServer(w, async (s) => {
    const r = await s.call('lead/call-now', { campaignId: OID.preview, contactId: OID.c1 }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const row = r.result.rows[0];
    assert.equal(row.campaignNumberUuid, OID.L1b);
    assert.equal(String(row._id), OID.L1b);
    assert.deepEqual([r.result.limit, r.result.total, r.result.campaignStatus], [1, 1, 'PROCESSING']);
    const L1b = leadOf(w, OID.L1b);
    assert.deepEqual([L1b.reservedTo, L1b.assignedTo, L1b.dialerHeldReason], ['u-sup', 'u-sup', null]);
    const hold = (new Date(L1b.reservationExpiresAt) - Date.now()) / 1000;
    assert.ok(hold > 118 && hold <= 120.5, 'the campaign\'s own preview window: 30 s + 30 s grace, at least 120 s (CampaignRepository.reservationWindowSeconds): ' + hold);
    assert.equal(r.result.contactDetails[0].contacts[0].name.first, 'Pat');
    assert.equal(leadOf(w, '6b00000000000000000000aa').reservedTo, null, 'the caller\'s other buffered lead went back');
  });
});

test('lead/call-now refusals: DNC, attempts used, in a call, held by another, outside hours, not preview, no consent', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    const code = async (body, user = SUP) => (await s.call('lead/call-now', { campaignId: OID.preview, ...body }, user)).json.error.code;
    assert.equal(await code({ contactId: OID.c6 }), 'LEAD_DNC');
    assert.equal(await code({ campaignNumberId: OID.L1 }), 'ATTEMPTS_USED');
    assert.equal(await code({ contactId: OID.c3 }), 'LEAD_IN_CALL');
    assert.equal(await code({ contactId: OID.c2 }), 'HELD_BY_OTHER');
    assert.equal(await code({ contactId: OID.c1 }, { ...SUP, extension: '' }), 'NO_EXTENSION');
    w.windows.lead = { open: false, reason: 'It is 6:12 am for this number (America/Denver).' };
    const r = await s.call('lead/call-now', { campaignId: OID.preview, contactId: OID.c1 }, SUP);
    assert.equal(r.status, 409);
    assert.equal(r.json.error.code, 'OUTSIDE_HOURS');
    assert.match(r.json.error.message, /6:12 am/);
    w.windows.lead = { open: true };
    w.windows.campaign = { open: false, reason: 'Calling hours are 09:00-17:00 today.' };
    assert.equal(await code({ contactId: OID.c1 }), 'OUTSIDE_HOURS');
    w.windows.campaign = { open: true };
    assert.equal((await s.call('lead/call-now', { campaignId: OID.pred, contactId: OID.c1 }, SUP)).json.error.code, 'NOT_PREVIEW');
    campaignOf(w, OID.preview).require_consent = true;
    assert.equal(await code({ contactId: OID.c1 }), 'NO_CONSENT');
    assert.equal(leadOf(w, OID.L1b).reservedTo, null, 'nothing was held by a refused call');
    await H.flush();
    const reasons = w.mainDB.colls.compliance_skips.docs.map((d) => d.reason).sort();
    assert.deepEqual(reasons, ['consent', 'dnc', 'hours'], 'refusals that are compliance holds are counted');
  });
});

test('lead/campaign-state: per contact, per campaign; agents only for campaigns they are on', { skip }, async () => {
  const w = world();
  await withServer(w, async (s) => {
    const r = await s.call('lead/campaign-state', { campaignId: OID.preview, contactIds: [OID.c1, OID.c5, OID.c2] }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const c1 = r.result.states[OID.c1][0];
    assert.equal(c1.campaignNumberId, OID.L1b, 'the open number speaks for the contact');
    assert.deepEqual([c1.requestStatus, c1.attemptsLeft, c1.numbers, c1.nextDueAt, c1.maxAttempts], ['SCHEDULED', 3, 2, 'now', 3]);
    const c5 = r.result.states[OID.c5][0];
    assert.deepEqual([c5.requestStatus, c5.owner.extension, c5.owner.name], ['CALLBACK_SCHEDULED', '1002', 'Bob Brown']);
    assert.equal(r.result.states[OID.c2][0].onScreenWith, 'u-bob');
    const mine = await s.call('lead/campaign-state', { contactIds: [OID.c1] }, AGENT_ANN);
    assert.deepEqual(mine.result.states[OID.c1].map((x) => x.campaignId).sort(), [OID.preview, OID.pred, OID.done].sort());
    const carol = await s.call('lead/campaign-state', { contactIds: [OID.c1] }, AGENT_CAROL);
    assert.deepEqual(carol.result.states, {});
    assert.equal((await s.call('lead/campaign-state', { campaignId: OID.preview, contactIds: [OID.c1] }, AGENT_CAROL)).status, 403);
    const p1 = (await s.call('lead/campaign-state', { campaignId: OID.preview, contactIds: [OID.c1] }, OTHER_CO)).status;
    assert.equal(p1, 404);
    assert.equal(writes(w.tenantDB.colls.campaign_number).length, 0, 'read-only');
  });
});

test('import/list and dnc/prevented-today: company-scoped reads', { skip }, async () => {
  const w = world();
  const now = Date.now();
  w.mainDB.colls.import_log.docs.push(
    { _id: 'i1', company_uuid: 'co-1', source: 'contacts', fileName: 'a.csv', added: 3, at: new Date(now - 2000), marker: H.MARK },
    { _id: 'i2', company_uuid: 'co-1', source: 'campaign-leads', fileName: 'b.csv', added: 5, at: new Date(now - 1000) },
    { _id: 'i3', company_uuid: 'co-2', source: 'contacts', fileName: 'secret.csv', added: 9, at: new Date(now) },
  );
  w.mainDB.colls.compliance_skips.docs.push(
    { _id: 'k1', company_uuid: 'co-1', reason: 'dnc', campaignId: OID.preview, leadId: 'x', day: 'd', at: new Date(now - 1000) },
    { _id: 'k2', company_uuid: 'co-1', reason: 'hours', campaignId: OID.preview, leadId: 'y', day: 'd', at: new Date(now - 1000) },
    { _id: 'k3', company_uuid: 'co-1', reason: 'dnc', campaignId: OID.preview, leadId: 'z', day: 'd', at: new Date(now - 3 * 86400000) },
    { _id: 'k4', company_uuid: 'co-2', reason: 'dnc', campaignId: OID.other, leadId: 'q', day: 'd', at: new Date(now - 1000) },
  );
  await withServer(w, async (s) => {
    const r = await s.call('import/list', { page: 1, limit: 10 }, SUP);
    assert.equal(r.status, 200);
    assert.deepEqual(r.result.rows.map((x) => x.id), ['i2', 'i1']);
    assert.equal('company_uuid' in r.result.rows[0], false);
    assert.equal('marker' in r.result.rows[1], false);
    assert.equal(r.result.total, 2);
    const only = await s.call('import/list', { source: 'contacts' }, SUP);
    assert.deepEqual(only.result.rows.map((x) => x.id), ['i1']);
    const p = await s.call('dnc/prevented-today', { timezone: 'UTC' }, SUP);
    assert.equal(p.status, 200);
    assert.equal(p.result.count, 1);
    assert.equal(p.result.timezone, 'UTC');
    assert.equal((await s.call('dnc/prevented-today', { timezone: 'Not/AZone' }, SUP)).result.timezone, 'UTC');
  });
});

test('compliance/report through the real route: the new totals and byCampaign, the old fields as they were', { skip }, async () => {
  const w = world();
  const today = new Date().toISOString().slice(0, 10);
  w.tenantDB.colls.campaign_call_logs.docs.push({ _id: 'cl1', time: new Date(), type: 'CAMPAIGN', status: 'ANSWERED', campaignId: OID.preview, billsec: 30 });
  w.mainDB.colls.compliance_counters.docs.push(
    { company_uuid: 'co-1', campaignId: OID.preview, day: today, outsideHours: 4, heldNoConsent: 0, dncBlocked: 2 },
    { company_uuid: 'co-1', campaignId: OID.pred, day: today, outsideHours: 1, heldNoConsent: 7, dncBlocked: 0 },
    { company_uuid: 'co-2', campaignId: OID.other, day: today, outsideHours: 50, heldNoConsent: 50, dncBlocked: 50 },
  );
  await withServer(w, async (s) => {
    const r = await s.call('compliance/report', { from: today, to: today, timezone: 'UTC' }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const res = r.json.data.result || r.json.data;
    assert.deepEqual([res.totals.outsideHours, res.totals.heldNoConsent, res.totals.dncBlocked], [5, 7, 2]);
    assert.deepEqual(res.byCampaign.map((x) => [x.campaignId, x.campaignName]), [[OID.pred, 'Autumn predictive'], [OID.preview, 'Spring preview']]);
    for (const k of ['window', 'totals', 'byDay', 'byNumber', 'daysOverCap']) assert.ok(k in res, k);
    const one = await s.call('compliance/report', { from: today, to: today, campaignId: OID.preview }, SUP);
    const res1 = one.json.data.result || one.json.data;
    assert.deepEqual([res1.totals.outsideHours, res1.totals.dncBlocked], [4, 2]);
  });
});

test('members/update add to a campaign whose team list is still null (the schema default)', { skip }, async () => {
  const w = world();
  const c = campaignOf(w, OID.done);
  c.members = null;
  await withServer(w, async (s) => {
    const r = await s.call('members/update', { campaignId: OID.done, add: [CAROL] }, SUP);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(campaignOf(w, OID.done).members.map((m) => m.user_uuid), ['u-carol']);
    assert.equal(r.result.queue, null, 'no queue record for this campaign: only the team list');
  });
});
