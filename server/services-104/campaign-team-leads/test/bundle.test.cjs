'use strict';
/*
 * MCM_CAMPAIGN_TEAM_LEADS_V1 - campaign-api's real code (modules from a
 * patched COPY of the bundle) and contact-api's real upload worker, against
 * fake databases. Where the bundle is not patched yet, the same work is also
 * run through the ORIGINAL code: everything it wrote before it still writes,
 * and the only new writes are the compliance counts and the import history.
 * Read-only: nothing under /var/www is written.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { skip, skipWorker, bundles, workerBundles, bootWorker, appRequire, contactRequire, tmpDir } = require('./bundle-loader.cjs');
const { OID, ANN, SUP, world, load, writes } = require('./world.cjs');
const { makeDb } = require('./fake-db.cjs');
const H = require('../mcm-campaign-team-leads.cjs');

const B = () => bundles();
const realSet = (...ids) => new Set(ids);
const scrub = (v) => JSON.parse(JSON.stringify(v, (k, x) => (['createdAt', 'updatedAt', 'reservedAt', 'reservationExpiresAt', 'dialerClaimedAt', 'startExecutionDate', '_id', 'insertedId'].includes(k) ? '<x>' : x)));
const tenantWrites = (w) => scrub(writes(w.tenantDB.colls.campaign_number));
const newMain = (w) => ['compliance_skips', 'compliance_counters', 'import_log'].map((n) => w.mainDB.colls[n].docs.length);

/* ── the server dialler ─────────────────────────────────────────────────── */

const ENGINE = realSet('./src/services/dialer/DialerEngine.ts', './src/helpers/CommonHelper.ts', './src/services/dialer/CampaignLiveState.ts');
const engineWorld = () => {
  const dncPhone = '+14155550909';
  const closedPhone = '+14155550808';
  const w = world({
    externals: {
      './src/repositories/CampaignRepository.ts': { CampaignRepository: { numberIsOnDncList: async (phone) => phone === dncPhone } },
    },
  });
  w.externals['./src/services/dialer/jurisdictions.ts'] = {
    leadCallingWindow: (phone) => (phone === closedPhone ? { open: false, nextOpenAt: new Date(Date.now() + 3600000), reason: 'It is 6:12 am for this number' } : { open: true }),
    jurisdictionFor: () => ({ abandon: { capPercent: 3 } }),
  };
  const T = w.tenantDB.colls.campaign_number;
  T.docs.length = 0;
  const base = { campaignId: OID.pred, company_uuid: 'co-1', requestStatus: 'SCHEDULED', startExecutionDate: null, isDnc: false, reservedTo: null, reservationExpiresAt: null, createdAt: new Date(Date.now() - 1000) };
  T.docs.push(
    { ...base, _id: '6b00000000000000000000e1', contactNumber: dncPhone, consent: { status: 'GIVEN' } },
    { ...base, _id: '6b00000000000000000000e2', contactNumber: '+14155550707', consent: { status: 'UNKNOWN' } },
    { ...base, _id: '6b00000000000000000000e3', contactNumber: closedPhone, consent: { status: 'GIVEN' } },
    { ...base, _id: '6b00000000000000000000e4', contactNumber: '+14155550606', consent: { status: 'GIVEN' } },
  );
  return w;
};
const engineCampaign = { _id: OID.pred, company_uuid: 'co-1', timezone: 'America/New_York', country: 'US', require_consent: true, domain: 'co1.example.test', dialMethod: 'PREDICTIVE' };

const runEngine = async (mods, w) => {
  const { DialerEngine } = load(mods, w, { real: ENGINE })('./src/services/dialer/DialerEngine.ts');
  DialerEngine.tenantModels = async () => ({ CampaignNumberModel: w.tenantDB.colls.campaign_number });
  const records = [];
  const state = { counters: { skipped: 0 }, record: (...a) => records.push(a) };
  const claimed = await DialerEngine.claimLeads(engineCampaign, 4, state);
  await H.flush();
  return { claimed: claimed.map((c) => String(c._id)), skipped: state.counters.skipped, records: records.length };
};

test('dialler: the same leads claimed and the same lead writes as before; each hold counted once', { skip }, async () => {
  const { patched, original } = B();
  H._reset();
  const w = engineWorld();
  const after = await runEngine(patched, w);
  assert.deepEqual(after.claimed, ['6b00000000000000000000e4']);
  const skips = w.mainDB.colls.compliance_skips.docs.map((d) => [d.leadId, d.reason]).sort();
  assert.deepEqual(skips, [['6b00000000000000000000e1', 'dnc'], ['6b00000000000000000000e2', 'consent'], ['6b00000000000000000000e3', 'hours']]);
  const counter = w.mainDB.colls.compliance_counters.docs;
  assert.equal(counter.length, 1);
  assert.deepEqual([counter[0].campaignId, counter[0].outsideHours, counter[0].heldNoConsent, counter[0].dncBlocked], [OID.pred, 1, 1, 1]);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  assert.equal(counter[0].day, today, "the campaign's own day");
  /* the same leads met again the same day (another tick, another process): not counted again */
  H._reset();
  const again = engineWorld();
  again.mainDB.colls.compliance_skips.docs.push(...w.mainDB.colls.compliance_skips.docs);
  again.mainDB.colls.compliance_counters.docs.push(...w.mainDB.colls.compliance_counters.docs);
  await runEngine(patched, again);
  assert.deepEqual([again.mainDB.colls.compliance_counters.docs[0].outsideHours, again.mainDB.colls.compliance_counters.docs[0].dncBlocked], [1, 1]);
  if (original) {
    H._reset();
    const w0 = engineWorld();
    const before = await runEngine(original, w0);
    assert.deepEqual(after, before);
    assert.deepEqual(tenantWrites(w), tenantWrites(w0));
    assert.deepEqual(newMain(w0), [0, 0, 0]);
  }
});

test('dialler: a counting failure never reaches the dialler', { skip }, async () => {
  const { patched } = B();
  H._reset();
  const w = engineWorld();
  w.mainDB.colls.compliance_skips.fail.updateOne = new Error('database down');
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    const r = await runEngine(patched, w);
    assert.deepEqual(r.claimed, ['6b00000000000000000000e4']);
  } finally {
    console.error = orig;
  }
  assert.ok(errors.some((e) => /a compliance count was not written: database down/.test(e)));
  assert.equal(w.mainDB.colls.compliance_counters.docs.length, 0);
});

/* ── the Preview hand-out ───────────────────────────────────────────────── */

const PREVIEW = realSet('./src/repositories/CampaignRepository.ts', './src/repositories/BaseTenantRepository.ts', './src/helpers/CommonHelper.ts', './src/utils/HttpException.ts', './src/models/interfaces/ICampaign.ts', './src/models/interfaces/ICampaignNumber.ts');
const previewWorld = (consent = false) => {
  const closedPhone = '+14155550808';
  const w = world({ preview: { require_consent: consent } });
  w.externals['./src/services/dialer/jurisdictions.ts'] = {
    leadCallingWindow: (phone) => (phone === closedPhone ? { open: false, nextOpenAt: new Date(Date.now() + 3600000), reason: 'It is 6:12 am for this number' } : { open: true }),
    jurisdictionFor: () => ({ abandon: { capPercent: 3 } }),
    normaliseCountry: (c) => c,
  };
  w.mainDB.colls.user_session.docs.push({ _id: 's-ann', userUuid: 'u-ann', companyUuid: 'co-1', extension: '1001', online: true, status: 'online' });
  const T = w.tenantDB.colls.campaign_number;
  T.docs.length = 0;
  const base = { campaignId: OID.preview, company_uuid: 'co-1', requestStatus: 'SCHEDULED', startExecutionDate: null, isDnc: false, reservedTo: null, reservationExpiresAt: null, ownerExtension: null, consent: { status: 'UNKNOWN' } };
  T.docs.push(
    { ...base, _id: '6b00000000000000000000f1', contactNumber: '+14155550606', createdAt: new Date(Date.now() - 4000) },
    { ...base, _id: '6b00000000000000000000f2', contactNumber: closedPhone, createdAt: new Date(Date.now() - 3000) },
    { ...base, _id: '6b00000000000000000000f3', contactNumber: '+14155550101', createdAt: new Date(Date.now() - 2000), consent: { status: 'GIVEN' } },
    { ...base, _id: '6b00000000000000000000f4', contactNumber: '+14155550102', createdAt: new Date(Date.now() - 1000) },
  );
  return w;
};
const runPreview = async (mods, w) => {
  const { CampaignRepository } = load(mods, w, { real: PREVIEW })('./src/repositories/CampaignRepository.ts');
  const campaign = w.mainDB.colls.campaign.docs.find((c) => c._id === OID.preview);
  const reason = await CampaignRepository.reserveRealtimeLeadBuffer({ campaignId: OID.preview }, { ...ANN, connectionTenant: 'mcm_test' }, campaign, 3);
  await H.flush();
  return { reason, held: w.tenantDB.colls.campaign_number.docs.filter((d) => d.reservedTo === 'u-ann').map((d) => d._id).sort() };
};

test('Preview hand-out: the same leads handed out and the same writes; do-not-call and calling-hours holds counted', { skip }, async () => {
  const { patched, original } = B();
  H._reset();
  const w = previewWorld();
  const after = await runPreview(patched, w);
  assert.deepEqual(after.held, ['6b00000000000000000000f3', '6b00000000000000000000f4']);
  assert.deepEqual(w.mainDB.colls.compliance_skips.docs.map((d) => [d.leadId, d.reason]).sort(), [['6b00000000000000000000f1', 'dnc'], ['6b00000000000000000000f2', 'hours']]);
  if (original) {
    H._reset();
    const w0 = previewWorld();
    const before = await runPreview(original, w0);
    assert.deepEqual(after, before);
    assert.deepEqual(tenantWrites(w), tenantWrites(w0));
    assert.deepEqual(newMain(w0), [0, 0, 0]);
  }
});

test('Preview hand-out on a consent campaign: due leads without consent counted (sampled), hand-out unchanged', { skip }, async () => {
  const { patched, original } = B();
  H._reset();
  const w = previewWorld(true);
  const after = await runPreview(patched, w);
  assert.deepEqual(after.held, ['6b00000000000000000000f3']);
  const consent = w.mainDB.colls.compliance_skips.docs.filter((d) => d.reason === 'consent').map((d) => d.leadId).sort();
  assert.deepEqual(consent, ['6b00000000000000000000f1', '6b00000000000000000000f2', '6b00000000000000000000f4']);
  /* sampled at most every 10 minutes per campaign */
  const n = w.tenantDB.colls.campaign_number.calls.length;
  H.noteConsentHeld(w.tenantDB.colls.campaign_number, { campaignId: OID.preview, company_uuid: 'co-1' }, async () => w.mainDB);
  await H.flush();
  assert.equal(w.tenantDB.colls.campaign_number.calls.length, n);
  if (original) {
    H._reset();
    const w0 = previewWorld(true);
    const before = await runPreview(original, w0);
    assert.deepEqual(after, before);
    assert.deepEqual(tenantWrites(w), tenantWrites(w0));
  }
});

test('held lead that turned do-not-call, and the random-lead path: counted, same writes', { skip }, async () => {
  const { patched, original } = B();
  const run = async (mods) => {
    H._reset();
    const w = previewWorld();
    const T = w.tenantDB.colls.campaign_number;
    T.docs[0].reservedTo = 'u-ann';
    T.docs[0].reservationExpiresAt = new Date(Date.now() + 60000);
    const { CampaignRepository } = load(mods, w, { real: PREVIEW })('./src/repositories/CampaignRepository.ts');
    const dnc = await CampaignRepository.getDncModel();
    const rows = await CampaignRepository.getNextNonDncReservedCampaignRows(T, dnc, 'co-1', { campaignId: OID.preview, reservedTo: 'u-ann' }, 3);
    const random = await CampaignRepository.campaignRandomContacts({ ...SUP }, 3, OID.preview);
    await H.flush();
    return { w, rows: rows.length, random: random.randomContacts.length };
  };
  const a = await run(patched);
  assert.equal(a.rows, 0);
  assert.deepEqual(a.w.mainDB.colls.compliance_skips.docs.map((d) => [d.leadId, d.reason]), [['6b00000000000000000000f1', 'dnc']], 'once, though both paths met it');
  if (original) {
    const b = await run(original);
    assert.deepEqual([a.rows, a.random], [b.rows, b.random]);
    assert.deepEqual(tenantWrites(a.w), tenantWrites(b.w));
  }
});

/* ── the compliance report ──────────────────────────────────────────────── */

test('compliance report: every field it returned before, unchanged; the counts added beside them', { skip }, async () => {
  const { patched, original } = B();
  const real = realSet('./src/repositories/ComplianceRepository.ts', './src/repositories/BaseTenantRepository.ts', './src/utils/HttpException.ts');
  const run = async (mods, counters) => {
    H._reset();
    const w = world();
    const today = new Date().toISOString().slice(0, 10);
    w.tenantDB.colls.campaign_call_logs.docs.push({ _id: 'cl1', time: new Date(), type: 'CAMPAIGN', status: 'ANSWERED', campaignId: OID.preview, billsec: 30 });
    if (counters) w.mainDB.colls.compliance_counters.docs.push({ company_uuid: 'co-1', campaignId: OID.preview, day: today, outsideHours: 2, heldNoConsent: 1, dncBlocked: 3 });
    const dayjs = appRequire('dayjs');
    dayjs.extend(appRequire('dayjs/plugin/utc'));
    dayjs.extend(appRequire('dayjs/plugin/timezone'));
    const { ComplianceRepository } = load(mods, w, { real })('./src/repositories/ComplianceRepository.ts');
    return ComplianceRepository.complianceReport({ from: today, to: today, timezone: 'UTC' }, SUP);
  };
  const after = await run(patched, true);
  assert.deepEqual([after.totals.outsideHours, after.totals.heldNoConsent, after.totals.dncBlocked], [2, 1, 3]);
  assert.equal(after.byCampaign[0].campaignName, 'Spring preview');
  assert.equal(after.skipsByDay.length, 1);
  const empty = await run(patched, false);
  assert.deepEqual([empty.totals.outsideHours, empty.totals.heldNoConsent, empty.totals.dncBlocked], [0, 0, 0]);
  assert.deepEqual(empty.byCampaign, []);
  if (original) {
    const before = await run(original, true);
    const strip = (r) => {
      const { byCampaign, skipsByDay, skips, ...rest } = r;
      const { outsideHours, heldNoConsent, dncBlocked, ...totals } = rest.totals;
      return { ...rest, totals };
    };
    assert.deepEqual(strip(after), before);
    assert.equal('byCampaign' in before, false);
  }
});

/* ── import history: campaign-api lead/upload ───────────────────────────── */

const LEAD = realSet('./src/repositories/LeadRepository.ts', './src/repositories/BaseTenantRepository.ts', './src/helpers/CommonHelper.ts', './src/utils/HttpException.ts');
const csv = (rows) => ['firstName,lastName,email,phone', ...rows].join('\n') + '\n';
const tmpFile = (name, text) => {
  const dir = tmpDir('mcm-team-upload-');
  const file = path.join(dir, `${Date.now()}_${name}`);
  fs.writeFileSync(file, text);
  return file;
};

test('campaign-api lead/upload: same contacts and figures as before; one import_log row with the counts', { skip }, async () => {
  const { patched, original } = B();
  const run = async (mods) => {
    H._reset();
    const w = world({ externals: { './src/services/CRMApiService.ts': { CRMApiService: { callCRMApi: async () => ({ data: {} }) } } } });
    w.tenantDB.colls.contact.docs.push({ _id: 'old1', companyId: 'co-1', contact: { phone: '+14155550111' }, groupMeta: [OID.g1], deletedAt: null });
    w.mainDB.colls.dnc_number.docs.push({ _id: 'dnc-2', company_uuid: 'co-1', phone: '+14155550112' });
    const file = tmpFile('october.csv', csv(['Pat,One,pat@example.test,+14155550111', 'Kim,Two,,+14155550112', 'Lee,Three,,+14155550113', 'Bad,Row,,abc', 'Kim,Again,,+14155550112']));
    const { LeadRepository } = load(mods, w, { real: LEAD })('./src/repositories/LeadRepository.ts');
    const stats = await LeadRepository.processLeadFile({ filePath: file, userData: { ...SUP }, groupId: [OID.g1] });
    return { w, stats, gone: !fs.existsSync(file) };
  };
  const a = await run(patched);
  assert.deepEqual(a.stats, { success: 2, fail: 1, duplicate: 2 });
  assert.equal(a.gone, true, 'the temp file is still removed');
  const row = a.w.mainDB.colls.import_log.docs[0];
  assert.deepEqual(
    [row.company_uuid, row.source, row.fileName, row.added, row.duplicates, row.unreadable, row.total, row.dnc, row.by.name, row.lists[0].name, row.errorFile],
    ['co-1', 'campaign-leads', 'october.csv', 2, 2, 1, 5, 1, 'Sue Super', 'October list', null],
  );
  assert.ok(row.startedAt <= row.at);
  if (original) {
    const b = await run(original);
    assert.deepEqual(a.stats, b.stats);
    assert.deepEqual(scrub(writes(a.w.tenantDB.colls.contact)), scrub(writes(b.w.tenantDB.colls.contact)));
    assert.equal(b.w.mainDB.colls.import_log.docs.length, 0);
  }
});

/* ── import history: contact-api's upload worker (the Leads page) ───────── */

test('contact-api upload worker: same contacts and figures as before; one import_log row', { skip: skipWorker }, async () => {
  const { patched, original } = workerBundles();
  const real = new Set(['./src/repositories/ContactRepository.ts', './src/repositories/BaseTenantRepository.ts', './src/helpers/CommonHelper.ts', './src/exceptions/HttpException.ts']);
  const run = async (mods) => {
    H._reset();
    const mainDB = makeDb(['user_session', 'import_log', 'dnc_numbers']);
    const tenantDB = makeDb(['contact', 'contact_group']);
    tenantDB.colls.contact_group.docs.push({ _id: OID.g1, groupName: 'October list', companyId: 'co-1' });
    tenantDB.colls.contact.docs.push({ _id: 'old1', companyId: 'co-1', type: 'LEAD', contact: { phone: '+14155550111' } });
    mainDB.colls.dnc_numbers.docs.push({ _id: 'd', company_uuid: null, phone: '+14155550113' });
    mainDB.colls.user_session.docs.push({ _id: 's', userUuid: 'u-sup', extension: '1009', socketId: ['sock'] });
    const sent = [];
    const req = bootWorker(mods, {
      real,
      externals: {
        './src/config/DatabaseManager.ts': { __esModule: true, default: { getInstance: () => ({ getMainDB: async () => mainDB, getTenantDB: async () => tenantDB }) } },
        './src/controllers/NatsController.ts': { NatsController: { requestEvent: async (s, p) => sent.push({ s, p }) } },
        './src/models/tenant/ContactGroupModel.ts': { seedDefaultContactGroups: async () => null },
        './src/services/CRMApiService.ts': { CRMApiService: {} },
        './src/queues/index.ts': { Queues: {} },
        './src/queues/jobOptions.ts': { defaultJobOptions: {} },
      },
    });
    const { ContactRepository } = req('./src/repositories/ContactRepository.ts');
    const file = tmpFile('leads.csv', ['first name,last name,phone', 'Pat,One,+14155550111', 'Kim,Two,+14155550112', 'Lee,Three,+14155550113', 'No,Phone,', 'Kim,Again,+14155550112'].join('\n') + '\n');
    const userData = { companyUuid: 'co-1', userUuid: 'u-sup', userName: 'Sue Super', extension: '1009', connectionTenant: 'mcm_test' };
    const stats = await ContactRepository.processContactFileOptimized({ filePath: file, userData, type: 'LEAD', belongsTo: OID.g1 });
    return { mainDB, tenantDB, stats, sent, gone: !fs.existsSync(file) };
  };
  const a = await run(patched);
  assert.deepEqual(a.stats, { success: 2, fail: 1, duplicate: 2 });
  assert.equal(a.gone, true);
  assert.equal(a.sent.length, 1, 'the completion notice still goes');
  const row = a.mainDB.colls.import_log.docs[0];
  assert.deepEqual(
    [row.company_uuid, row.source, row.fileName, row.type, row.added, row.duplicates, row.unreadable, row.dnc, row.by.user_uuid, row.by.name, row.lists[0].name],
    ['co-1', 'contacts', 'leads.csv', 'LEAD', 2, 2, 1, 1, 'u-sup', 'Sue Super', 'October list'],
  );
  if (original) {
    const b = await run(original);
    assert.deepEqual(a.stats, b.stats);
    assert.deepEqual(scrub(writes(a.tenantDB.colls.contact)), scrub(writes(b.tenantDB.colls.contact)));
    assert.equal(b.mainDB.colls.import_log.docs.length, 0);
  }
});

test('import history: a failure to write it never fails the upload', { skip }, async () => {
  const { patched } = B();
  H._reset();
  const w = world({ externals: { './src/services/CRMApiService.ts': { CRMApiService: { callCRMApi: async () => ({ data: {} }) } } } });
  w.mainDB.colls.import_log.fail.insertOne = new Error('disk full');
  const errors = [];
  const orig = console.error;
  console.error = (...x) => errors.push(x.join(' '));
  try {
    const file = tmpFile('x.csv', csv(['Pat,One,,+14155550144']));
    const { LeadRepository } = load(patched, w, { real: LEAD })('./src/repositories/LeadRepository.ts');
    const stats = await LeadRepository.processLeadFile({ filePath: file, userData: { ...SUP }, groupId: [OID.g1] });
    assert.deepEqual(stats, { success: 1, fail: 0, duplicate: 0 });
  } finally {
    console.error = orig;
  }
  assert.ok(errors.some((e) => /import history not written: disk full/.test(e)));
});
