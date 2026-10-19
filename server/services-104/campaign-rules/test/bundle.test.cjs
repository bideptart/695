'use strict';
/*
 * MCM_CAMPAIGN_RULES_V1 - campaign-api's real code (modules from a patched
 * COPY of the bundle) against fake databases. Where the live bundle is still
 * unpatched, the same request is also run through the ORIGINAL code, to show
 * what changed and that an unchanged request does exactly what it did.
 * Read-only: nothing under /var/www is written. Skipped without a bundle.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { skip, bundles, appRequire } = require('./bundle-loader.cjs');
const { OID, USER, world, load, saveRequest } = require('./world.cjs');

const B = () => bundles();
const ADMIN = { ...USER, role: 'ADMIN', user_uuid: 'u-admin', first_name: 'Olive', last_name: 'Owner' };

const realSet = (...ids) => new Set(ids);
const NOTE_MODS = realSet(
  './src/repositories/CallNotesWithDispositionRepository.ts',
  './src/repositories/BaseTenantRepository.ts',
  './src/repositories/DncRepository.ts',
  './src/helpers/CommonHelper.ts',
  './src/exceptions/HttpException.ts',
  './src/utils/HttpException.ts',
);
const DNC_MODS = realSet(
  './src/repositories/DncRepository.ts',
  './src/repositories/BaseTenantRepository.ts',
  './src/helpers/CommonHelper.ts',
  './src/exceptions/HttpException.ts',
  './src/utils/HttpException.ts',
);

const noteRepo = (mods, w, opts) => load(mods, w, { real: NOTE_MODS, ...opts })('./src/repositories/CallNotesWithDispositionRepository.ts').CallNotesWithDispositionRepository;
const dncRepo = (mods, w) => load(mods, w, { real: DNC_MODS })('./src/repositories/DncRepository.ts').DncRepository;
const lead = (w, id) => w.tenantDB.colls.campaign_number.docs.find((d) => String(d._id) === id);
const note = (w) => w.tenantDB.colls.call_notes_with_disposition.docs[0];
const writes = (coll) => coll.calls.filter((c) => !['find', 'findOne', 'exists', 'countDocuments', 'aggregate'].includes(c.op));
const scrub = (v) => JSON.parse(JSON.stringify(v, (k, x) => (k === 'createdAt' || k === 'wrapUpEndDate' ? '<t>' : x)));

/* ── validation ─────────────────────────────────────────────────────────── */

test('outcome editor payload: refused today, accepted and normalised after the patch', { skip }, () => {
  const editor = {
    dispositionType: 'AGENT',
    disposition: { name: 'Not interested', description: '', parent: null },
    outcome: { endsLead: true, addsToDnc: false, schedulesCallback: false, retryAfter: { period: 3, unit: 'hr' } },
  };
  const { patched, original } = B();
  const w = world();
  const after = load(patched, w, { real: realSet('./src/schemas/Disposition.ts') })('./src/schemas/Disposition.ts');
  assert.equal(after.createDispositionValidation.validate(editor).error, undefined);
  assert.equal(after.createDispositionValidation.validate({ dispositionType: 'AGENT', disposition: { name: 'x' }, endsLead: true, retryPeriod: '15', retryUnit: 'min', countsAs: 'success' }).error, undefined);
  assert.match(after.createDispositionValidation.validate({ ...editor, outcome: { retryAfter: { period: 3, unit: 'weeks' } } }).error.message, /unit/);
  assert.match(after.createDispositionValidation.validate({ ...editor, outcome: { countsAs: 'GREAT' } }).error.message, /countsAs/);
  /* an old client's request still passes */
  assert.equal(after.createDispositionValidation.validate({ dispositionType: 'AGENT', disposition: { name: 'x', description: 'y' } }).error, undefined);
  assert.match(after.createDispositionValidation.validate({ dispositionType: 'AGENT', disposition: {} }).error.message, /Disposition name is required/);
  if (original) {
    const before = load(original, w, { real: realSet('./src/schemas/Disposition.ts') })('./src/schemas/Disposition.ts');
    const err = before.createDispositionValidation.validate(editor, { abortEarly: false }).error;
    assert.ok(err, 'today the editor payload is refused');
    assert.match(err.message, /"disposition.parent" is not allowed/);
  }
});

test('do-not-call validation: reason / origin / expiry on add, filters on list, reason on remove, open sync window', { skip }, () => {
  const { patched, original } = B();
  const w = world();
  const v = load(patched, w, { real: realSet('./src/schemas/Dnc.ts') })('./src/schemas/Dnc.ts');
  const future = new Date(Date.now() + 86400000).toISOString();
  assert.equal(v.addNumberToDncValidation.validate({ name: 'Pat', phone: '+14155550101', expires_at: future, reason: 'Asked twice', origin: 'agent' }).error, undefined);
  assert.equal(v.addNumberToDncValidation.validate({ name: 'Pat', phone: '+14155550101', expires_at: null }).error, undefined);
  assert.match(v.addNumberToDncValidation.validate({ name: 'Pat', phone: '+1', origin: 'outcome' }).error.message, /origin must be manual or agent/);
  assert.match(v.addNumberToDncValidation.validate({ name: 'Pat', phone: '+1', expiresAt: 'soon' }).error.message, /expiry date/);
  assert.equal(v.dncListValidation.validate({ page: 1, origin: 'agent', expiringWithinDays: 30 }).error, undefined);
  assert.ok(v.dncListValidation.validate({ origin: 'martians' }).error);
  assert.equal(v.removeDncValidation.validate({ dncId: 'x', reason: 'Customer asked' }).error, undefined);
  assert.equal(v.syncFtcDncValidation.validate({}).error, undefined);
  if (original) {
    const o = load(original, w, { real: realSet('./src/schemas/Dnc.ts') })('./src/schemas/Dnc.ts');
    assert.match(o.addNumberToDncValidation.validate({ name: 'Pat', phone: '+14155550101', expires_at: null }).error.message, /"expires_at" is not allowed/, 'today the Add a number form is refused');
  }
});

/* ── schemas (real mongoose, no connection) ─────────────────────────────── */

test('schemas keep the new fields and add nothing to a record saved without them', { skip }, () => {
  const { patched } = B();
  const mongoose = appRequire('mongoose');
  const m = new mongoose.Mongoose();
  const w = world({ externals: { mongoose: m } });
  const req = load(patched, w, { real: realSet('./src/models/DispositionModel.ts', './src/models/DncNumberModel.ts') });
  const D = m.model('D', req('./src/models/DispositionModel.ts').DispositionSchema);
  const withRules = new D({ disposition: { name: 'A', parent: OID.ended }, outcome: { endsLead: true, retryAfter: null } }).toObject();
  assert.equal(withRules.disposition.parent, OID.ended);
  assert.deepEqual(withRules.outcome, { endsLead: true, retryAfter: null });
  const old = new D({ disposition: { name: 'A' } }).toObject();
  assert.equal('outcome' in old, false);
  assert.equal('parent' in old.disposition, false);
  const N = m.model('N', req('./src/models/DncNumberModel.ts').DncNumberSchema);
  const n = new N({ createdById: 'u', name: 'P', phone: '+1', origin: 'agent', reason: 'r', expiresAt: '2030-01-01', createdByName: 'Ann' });
  assert.equal(n.validateSync(), undefined);
  assert.ok(n.expiresAt instanceof Date);
  assert.ok(new N({ createdById: 'u', name: 'P', phone: '+1', origin: 'martians' }).validateSync());
  const plain = new N({ createdById: 'u', name: 'P', phone: '+1' }).toObject();
  for (const k of ['reason', 'origin', 'expiresAt', 'createdByName', 'expiryTenant', 'expiryCleared']) assert.equal(k in plain, false, k);
});

/* ── dispositions ───────────────────────────────────────────────────────── */

test('disposition upsert: stores the editor rules normalised; a request without rules writes exactly what it did', { skip }, async () => {
  const { patched, original } = B();
  const real = realSet('./src/repositories/DispositionRepository.ts', './src/repositories/BaseTenantRepository.ts', './src/utils/HttpException.ts');
  const run = async (mods, body) => {
    const w = world();
    const repo = load(mods, w, { real })('./src/repositories/DispositionRepository.ts').DispositionRepository;
    await repo.upsert(body, USER);
    return w.tenantDB.colls.Disposition;
  };
  const created = await run(patched, { dispositionType: 'AGENT', disposition: { name: 'New one', description: '', parent: OID.ended }, outcome: { endsLead: true, retryAfter: { period: 3, unit: 'hr' } } });
  const doc = created.docs.find((d) => d.disposition.name === 'New one');
  assert.deepEqual(doc.outcome, { endsLead: true, stopNumber: false, addsToDnc: false, schedulesCallback: false, retryAfter: { period: 3, unit: 'HOUR' }, rightParty: false, noteRequired: false, countsAs: 'NEUTRAL' });
  assert.equal(doc.disposition.parent, OID.ended);

  const flat = await run(patched, { dispositionType: 'AGENT', disposition: { name: 'Flat' }, endsLead: true, addsToDnc: true, retryPeriod: '45', retryUnit: 'min', countsAs: 'failure', noteRequired: true });
  const f = flat.docs.find((d) => d.disposition.name === 'Flat').outcome;
  assert.deepEqual([f.endsLead, f.addsToDnc, f.retryAfter, f.countsAs, f.noteRequired], [true, true, { period: 45, unit: 'MIN' }, 'FAILURE', true]);

  const updated = await run(patched, { uuid: OID.retry, dispositionType: 'AGENT', disposition: { name: 'Busy - try later' }, outcome: { retryAfter: { period: 1, unit: 'day' }, countsAs: 'NEUTRAL' } });
  assert.deepEqual(updated.docs.find((d) => d._id === OID.retry).outcome.retryAfter, { period: 1, unit: 'DAY' });

  /* an old client renames an outcome: its rules stay */
  const renamed = await run(patched, { uuid: OID.ended, dispositionType: 'AGENT', disposition: { name: 'Not interested now' } });
  assert.equal(renamed.docs.find((d) => d._id === OID.ended).outcome.endsLead, true);

  if (original) {
    for (const body of [
      { dispositionType: 'AGENT', disposition: { name: 'Plain', description: 'd' } },
      { uuid: OID.plain, dispositionType: 'AGENT', disposition: { name: 'Interested', description: 'x' } },
    ]) {
      const a = await run(original, body);
      const b = await run(patched, body);
      assert.deepEqual(scrub(writes(b)), scrub(writes(a)), 'same writes for ' + JSON.stringify(body));
    }
  }
});

test('disposition list returns the rules', { skip }, async () => {
  const { patched } = B();
  const w = world();
  const repo = load(patched, w, { real: realSet('./src/repositories/DispositionRepository.ts', './src/repositories/BaseTenantRepository.ts', './src/utils/HttpException.ts') })('./src/repositories/DispositionRepository.ts').DispositionRepository;
  await repo.list({ page: 1, limit: 25 }, USER);
  const pipeline = w.tenantDB.colls.Disposition.calls.find((c) => c.op === 'aggregate').args[0];
  const project = pipeline[1].$facet.rows.find((s) => s.$project).$project;
  assert.equal(project.outcome, 1);
  assert.equal(project.disposition, 1);
});

/* ── the wrap-up save ───────────────────────────────────────────────────── */

test('wrap-up save without rules: exactly the writes it made before', { skip }, async (t) => {
  const { patched, original } = B();
  if (!original) return t.skip('live bundle already patched - nothing to compare with');
  const cases = [
    saveRequest(OID.plain, 'Interested', { note: { note: 'nice chat', name: 'Ann Agent', extension: '1001', user_uuid: 'u-1' } }),
    saveRequest(null, null, { note: { note: 'just a note', name: 'Ann Agent', extension: '1001', user_uuid: 'u-1' } }),
    saveRequest('', 'Some outcome nobody defined'),
    saveRequest(OID.plain, 'Interested', { callbackScheduledDate: new Date(Date.now() + 3600000).toISOString(), callbackOwner: 'ME' }),
    { contactPhone: '+14155550101', source: 'QUEUE', disposition: { _id: OID.plain, disposition: 'Interested', name: 'Ann', extension: '1001', uuid: 'u-1', createdAt: new Date().toISOString() } },
  ];
  for (const body of cases) {
    const runs = [];
    for (const mods of [original, patched]) {
      const w = world();
      const out = await noteRepo(mods, w).callNoteDispositionSave(JSON.parse(JSON.stringify(body)), USER);
      runs.push({
        out,
        notes: writes(w.tenantDB.colls.call_notes_with_disposition),
        leads: writes(w.tenantDB.colls.campaign_number),
        dnc: writes(w.mainDB.colls.dnc_number),
        live: writes(w.mainDB.colls.LiveCall),
        published: w.published,
      });
    }
    assert.ok(runs[0].notes.length > 0 && runs[0].published.length > 0, 'the save wrote something to compare');
    assert.deepEqual(scrub(runs[1]), scrub(runs[0]), 'request: ' + JSON.stringify(body).slice(0, 120));
  }
});

test('noteRequired: refused with 422 before anything is saved; saved when the note is there', { skip }, async () => {
  const { patched } = B();
  const w = world();
  const repo = noteRepo(patched, w);
  await assert.rejects(repo.callNoteDispositionSave(saveRequest(OID.note, 'Sale'), USER), (e) => e.status === 422 && e.message === 'A note is required for this outcome');
  await assert.rejects(repo.callNoteDispositionSave(saveRequest(OID.note, 'Sale', { note: { note: '   ', name: 'Ann', extension: '1001', user_uuid: 'u-1' } }), USER), /A note is required/);
  assert.equal(writes(w.tenantDB.colls.call_notes_with_disposition).length, 0);
  assert.equal(writes(w.tenantDB.colls.campaign_number).length, 0);
  assert.equal(w.published.length, 0);
  await repo.callNoteDispositionSave(saveRequest(OID.note, 'Sale', { note: { note: 'Bought the gold plan', name: 'Ann', extension: '1001', user_uuid: 'u-1' } }), USER);
  assert.equal(note(w).countsAs, 'SUCCESS');
  assert.equal(note(w).rightParty, true);
  assert.equal(note(w).outcomeRule.name, 'Sale');
});

test('endsLead: every open row of the person in the campaign is finished, reservation released; the call note carries countsAs / rightParty', { skip }, async () => {
  const { patched } = B();
  const w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.ended, 'Not interested'), USER);
  for (const id of [OID.L1, OID.L1b]) {
    assert.equal(lead(w, id).requestStatus, 'COMPLETED', id);
    assert.equal(lead(w, id).reservedTo, null);
    assert.equal(lead(w, id).endedByOutcome.name, 'Not interested');
  }
  assert.equal(lead(w, OID.L2).requestStatus, 'SCHEDULED', 'another person is untouched');
  assert.equal(note(w).countsAs, 'FAILURE');
  assert.equal(note(w).rightParty, true);
  assert.equal(w.mainDB.colls.dnc_number.docs.length, 0);
  const upd = w.tenantDB.colls.campaign_number.calls.find((c) => c.op === 'updateMany');
  assert.equal(upd.args[2].strict, false);
});

test('a sub-outcome sent as "Parent › Child" and an outcome found by name both apply; another company\'s outcome never does', { skip }, async () => {
  const { patched } = B();
  let w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest('', 'Not interested › Price'), USER);
  assert.equal(lead(w, OID.L1).requestStatus, 'COMPLETED');
  w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest('not-an-id', 'Not interested'), USER);
  assert.equal(lead(w, OID.L1).requestStatus, 'COMPLETED');
  w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.foreign, 'Secret outcome'), USER);
  assert.equal(lead(w, OID.L1).requestStatus, 'SCHEDULED');
  assert.equal(note(w).countsAs, undefined);
});

test('a callback booked in the same request wins over ending the lead; the callback path is unchanged', { skip }, async () => {
  const { patched } = B();
  const at = new Date(Date.now() + 2 * 3600000).toISOString();
  let w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.ended, 'Not interested', { callbackScheduledDate: at, callbackOwner: 'ME' }), USER);
  assert.equal(lead(w, OID.L1).requestStatus, 'CALLBACK_SCHEDULED');
  assert.equal(lead(w, OID.L1).ownerExtension, '1001');
  assert.equal(lead(w, OID.L1b).requestStatus, 'SCHEDULED');
  /* an outcome that says a callback is owed never ends the lead by itself */
  w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.callback, 'Call back later'), USER);
  assert.equal(lead(w, OID.L1).requestStatus, 'SCHEDULED');
});

test('stopNumber: only this number', { skip }, async () => {
  const { patched } = B();
  const w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.stop, 'Wrong number'), USER);
  assert.equal(lead(w, OID.L1).requestStatus, 'COMPLETED');
  assert.equal(lead(w, OID.L1b).requestStatus, 'SCHEDULED');
});

test('addsToDnc: the number goes on the list through the normal add path (origin outcome, reason = outcome) and the leads are flagged', { skip }, async () => {
  const { patched } = B();
  const w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.dnc, 'Do not call'), USER);
  const row = w.mainDB.colls.dnc_number.docs[0];
  assert.equal(row.company_uuid, 'co-1');
  assert.equal(row.phone, '+14155550101');
  assert.equal(row.origin, 'outcome');
  assert.equal(row.reason, 'Do not call');
  assert.equal(row.createdByName, 'Ann Agent');
  assert.equal(row.createdById, 'u-1');
  assert.equal(lead(w, OID.L1).isDnc, true);
  assert.equal(w.tenantDB.colls.contact.docs[0].flags.is_dnc, true);
  /* already on the list: no error, nothing doubled */
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.dnc, 'Do not call'), USER);
  assert.equal(w.mainDB.colls.dnc_number.docs.length, 1);
});

test('retryAfter: an answered lead is put back for later; a waiting lead just moves; never with a callback', { skip }, async () => {
  const { patched } = B();
  let w = world({ l1Status: 'COMPLETED' });
  const t0 = Date.now();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.retry, 'Busy - try later'), USER);
  let l = lead(w, OID.L1);
  assert.equal(l.requestStatus, 'SCHEDULED');
  assert.ok(Math.abs(+l.startExecutionDate - (t0 + 2 * 3600000)) < 5000);
  assert.equal(l.remainingCallAttempts, 1);
  w = world();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.retry, 'Busy - try later'), USER);
  assert.ok(+lead(w, OID.L1).startExecutionDate > t0 + 3600000);
  w = world({ l1Status: 'IN_PROCESS' });
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.retry, 'Busy - try later'), USER);
  assert.equal(lead(w, OID.L1).requestStatus, 'IN_PROCESS', 'a lead still being dialled is not touched');
  w = world();
  const at = new Date(Date.now() + 86400000).toISOString();
  await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.retry, 'Busy - try later', { callbackScheduledDate: at }), USER);
  l = lead(w, OID.L1);
  assert.equal(l.requestStatus, 'CALLBACK_SCHEDULED');
  assert.equal(new Date(l.startExecutionDate).toISOString(), at);
});

test('a failure in the extra actions is logged and the save stands; a failed outcome lookup saves without rules', { skip }, async () => {
  const { patched } = B();
  let w = world();
  w.tenantDB.colls.campaign_number.fail.updateMany = new Error('disk full');
  const errs = [];
  const orig = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    const out = await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.dnc, 'Do not call'), USER);
    assert.deepEqual(out, { messages: 'Note saved successfully.' });
  } finally {
    console.error = orig;
  }
  assert.ok(note(w), 'call note saved');
  assert.ok(errs.some((e) => /MCM_CAMPAIGN_RULES_V1.*could not finish the lead: disk full/.test(e)));
  w = world();
  w.tenantDB.colls.Disposition.fail.findOne = new Error('db away');
  console.error = () => {};
  try {
    await noteRepo(patched, w).callNoteDispositionSave(saveRequest(OID.note, 'Sale'), USER);
  } finally {
    console.error = orig;
  }
  assert.ok(note(w), 'saved without the rules (no note required when the rule cannot be read)');
});

/* ── do-not-call ────────────────────────────────────────────────────────── */

test('dnc/add: origin, who and why are kept; a past expiry is refused; a lapsed entry makes way and is logged', { skip }, async () => {
  const { patched } = B();
  const w = world();
  const repo = dncRepo(patched, w);
  await repo.addNumberToDnc({ name: 'Pat', phone: '+14156021234' }, USER);
  let row = w.mainDB.colls.dnc_number.docs[0];
  assert.deepEqual([row.origin, row.createdByName, row.reason, row.expiresAt], ['manual', 'Ann Agent', undefined, undefined]);
  const until = new Date(Date.now() + 30 * 86400000).toISOString();
  await repo.addNumberToDnc({ name: 'Sam', phone: '+14156021299', origin: 'agent', reason: 'Asked on the call', expires_at: until }, USER);
  row = w.mainDB.colls.dnc_number.docs[1];
  assert.deepEqual([row.origin, row.reason, new Date(row.expiresAt).toISOString(), row.expiryTenant], ['agent', 'Asked on the call', until, 'mcm_test']);
  await assert.rejects(repo.addNumberToDnc({ name: 'Old', phone: '+14156025678', expiresAt: '2020-01-01' }, USER), (e) => e.status === 422 && /future/.test(e.message));
  await assert.rejects(repo.addNumberToDnc({ name: 'Pat', phone: '+14156021234' }, USER), (e) => e.status === 409);
  /* lapse the first one: adding it again works, and the lapsed entry is in the removal log */
  w.mainDB.colls.dnc_number.docs[0].expiresAt = new Date(Date.now() - 1000);
  await repo.addNumberToDnc({ name: 'Pat again', phone: '+14156021234' }, USER);
  assert.equal(w.mainDB.colls.dnc_number.docs.filter((d) => d.phone === '+14156021234').length, 1);
  const logged = w.mainDB.colls.dnc_removal_log.docs[0];
  assert.equal(logged.reason, 'Expired; the number was added again');
  assert.equal(logged.company_uuid, 'co-1');
});

test('dnc/list: origin and expiringWithinDays filters, and the new columns', { skip }, async () => {
  const { patched } = B();
  const w = world();
  const day = 86400000;
  w.mainDB.colls.dnc_number.docs.push(
    { _id: 'a', company_uuid: 'co-1', phone: '+1', origin: 'agent', expiresAt: new Date(Date.now() + 5 * day) },
    { _id: 'b', company_uuid: 'co-1', phone: '+2', origin: 'manual', expiresAt: new Date(Date.now() + 50 * day) },
    { _id: 'c', company_uuid: 'co-1', phone: '+3', origin: 'agent' },
    { _id: 'd', company_uuid: 'co-2', phone: '+4', origin: 'agent' },
  );
  const repo = dncRepo(patched, w);
  const ids = async (body) => (await repo.dncList(body, USER)).rows.map((r) => r._id).sort();
  assert.deepEqual(await ids({}), ['a', 'b', 'c']);
  assert.deepEqual(await ids({ origin: 'agent' }), ['a', 'c']);
  assert.deepEqual(await ids({ expiringWithinDays: 30 }), ['a']);
  const pipeline = w.mainDB.colls.dnc_number.calls.filter((c) => c.op === 'aggregate').pop().args[0];
  const project = pipeline[1].$facet.rows.find((s) => s.$project).$project;
  for (const k of ['reason', 'origin', 'expiresAt', 'expires_at', 'createdById', 'createdByName', 'name', 'phone', 'source', 'createdAt']) assert.ok(k in project, k);
});

test('dnc/remove: the removal is logged (who, why) before the row goes; no log, no removal', { skip }, async () => {
  const { patched } = B();
  const w = world();
  w.mainDB.colls.dnc_number.docs.push({ _id: '6f0000000000000000000001', company_uuid: 'co-1', phone: '+14156021234', name: 'Pat', origin: 'agent', reason: 'asked', createdById: 'u-9', createdByName: 'Bo' });
  w.mainDB.colls.dnc_number.docs.push({ _id: '6f0000000000000000000002', company_uuid: 'co-1', phone: '+14156021299', name: 'Sam' });
  const repo = dncRepo(patched, w);
  await repo.removeDnc({ dncId: '6f0000000000000000000001', reason: 'Customer opted back in' }, USER);
  const log = w.mainDB.colls.dnc_removal_log.docs[0];
  assert.deepEqual([log.phone, log.removedById, log.removedByName, log.reason, log.entry.createdByName], ['+14156021234', 'u-1', 'Ann Agent', 'Customer opted back in', 'Bo']);
  assert.equal(w.mainDB.colls.dnc_number.docs.length, 1);
  await repo.removeDnc({ dncId: '6f0000000000000000000002' }, USER);
  assert.equal(w.mainDB.colls.dnc_removal_log.docs[1].reason, null, 'reason is optional');
  w.mainDB.colls.dnc_number.docs.push({ _id: '6f0000000000000000000003', company_uuid: 'co-1', phone: '+14156025678', name: 'Kim' });
  w.mainDB.colls.dnc_removal_log.fail.insertOne = new Error('log down');
  await assert.rejects(repo.removeDnc({ dncId: '6f0000000000000000000003' }, USER), (e) => e.status === 422);
  assert.ok(w.mainDB.colls.dnc_number.docs.find((d) => d._id === '6f0000000000000000000003'), 'kept when the log cannot be written');
});

test('upload: new entries say origin upload; a lapsed entry is replaced rather than counted as a duplicate', { skip }, async () => {
  const { patched } = B();
  const w = world();
  w.mainDB.colls.dnc_number.docs.push({ _id: 'old', company_uuid: 'co-1', phone: '+14156025678', name: 'Kim', expiresAt: new Date(Date.now() - 1000) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-rules-up-'));
  const file = path.join(dir, 'list.csv');
  fs.writeFileSync(file, 'name,email,phone\nPat,,+14156021234\nKim,,+14156025678\n');
  const summary = await dncRepo(patched, w).processDncFile({ filePath: file, userData: USER, countryPrefix: null, strictCountryCode: false });
  assert.deepEqual(summary, { success: 2, fail: 0, duplicate: 0 });
  for (const d of w.mainDB.colls.dnc_number.docs) {
    assert.equal(d.origin, 'upload');
    assert.equal(d.createdByName, 'Ann Agent');
  }
  assert.equal(w.mainDB.colls.dnc_removal_log.docs.length, 1);
});

test('registry sync: entries say origin registry (US numbers only, as before)', { skip }, async () => {
  const { patched } = B();
  const w = world({ ftcPages: [[{ attributes: { 'company-phone-number': '4156021234' } }]] });
  const prev = { url: process.env.DNC_URL, key: process.env.DNC_API_KEY };
  process.env.DNC_URL = 'https://ftc.invalid/';
  process.env.DNC_API_KEY = 'test';
  try {
    const result = await dncRepo(patched, w).syncFtcDnc({ createdDateFrom: '2026-10-12 00:00:00', createdDateTo: '2026-10-19 23:59:59' });
    assert.equal(result.insertedPhones, 1);
  } finally {
    if (prev.url === undefined) delete process.env.DNC_URL; else process.env.DNC_URL = prev.url;
    if (prev.key === undefined) delete process.env.DNC_API_KEY; else process.env.DNC_API_KEY = prev.key;
  }
  const row = w.mainDB.colls.dnc_number.docs[0];
  assert.deepEqual([row.company_uuid, row.phone, row.origin, row.createdById], [null, '+14156021234', 'registry', 'system-ftc-sync']);
});

/* ── the dialler's checks and template scope ────────────────────────────── */

const CAMPAIGN_MODS = realSet(
  './src/repositories/CampaignRepository.ts',
  './src/repositories/BaseTenantRepository.ts',
  './src/helpers/CommonHelper.ts',
  './src/exceptions/HttpException.ts',
  './src/utils/HttpException.ts',
  './src/models/interfaces/ICampaignNumber.ts',
  './src/models/interfaces/ICampaign.ts',
);
const campaignRepo = (mods, w) => load(mods, w, { real: CAMPAIGN_MODS })('./src/repositories/CampaignRepository.ts').CampaignRepository;

test('an expired do-not-call entry stops blocking the dialler (single check and the campaign-wide set)', { skip }, async () => {
  const { patched, original } = B();
  const day = 86400000;
  const seed = (w) => w.mainDB.colls.dnc_number.docs.push(
    { _id: 'x1', company_uuid: 'co-1', phone: '+14156021234', expiresAt: new Date(Date.now() - day) },
    { _id: 'x2', company_uuid: 'co-1', phone: '+14156021299', expiresAt: new Date(Date.now() + day) },
    { _id: 'x3', company_uuid: 'co-1', phone: '+14156025678' },
    { _id: 'x4', company_uuid: null, phone: '+12125551234', expiresAt: null },
  );
  const w = world();
  seed(w);
  const repo = campaignRepo(patched, w);
  const M = w.mainDB.models.dnc_number;
  assert.equal(await repo.isNumberInDnc(M, '+1 (415) 602-1234', 'co-1'), false, 'lapsed');
  assert.equal(await repo.isNumberInDnc(M, '4156021299', 'co-1'), true, 'still ahead');
  assert.equal(await repo.isNumberInDnc(M, '+14156025678', 'co-1'), true, 'no expiry');
  assert.equal(await repo.isNumberInDnc(M, '+12125551234', 'co-1'), true, 'registry');
  assert.equal(await repo.numberIsOnDncList('+14156021234', 'co-1'), false);
  const set = await repo.getScopedDncNormalizedPhoneSet(M, 'co-1');
  assert.deepEqual([...set].sort(), ['2125551234', '4156021299', '4156025678']);
  if (original) {
    const w0 = world();
    seed(w0);
    assert.equal(await campaignRepo(original, w0).isNumberInDnc(w0.mainDB.models.dnc_number, '+14156021234', 'co-1'), true, 'today a lapsed entry blocks for ever');
  }
});

test('template detail and delete: only the caller\'s company', { skip }, async () => {
  const { patched, original } = B();
  const w = world();
  const repo = campaignRepo(patched, w);
  const own = await repo.campaignDetailByIdTemplate({ campaignId: OID.tplOwn }, USER);
  assert.equal(own.name, 'Own template');
  await assert.rejects(repo.campaignDetailByIdTemplate({ campaignId: OID.tplOther }, USER), /does not exist/);
  await assert.rejects(repo.deleteCampaignTemplate({ campaignId: OID.tplOther }, USER), /does not exist/);
  assert.equal(w.mainDB.colls.campaign_template.docs.length, 2);
  const exists = w.mainDB.colls.campaign_template.calls.find((c) => c.op === 'exists');
  assert.equal(exists.args[0].company_uuid, 'co-1');
  await repo.deleteCampaignTemplate({ campaignId: OID.tplOwn }, USER);
  assert.equal(w.mainDB.colls.campaign_template.docs.length, 1);
  if (original) {
    const w0 = world();
    const leaked = await campaignRepo(original, w0).campaignDetailByIdTemplate({ campaignId: OID.tplOther }, USER);
    assert.equal(leaked.name, 'Another company template', 'today another company\'s template is readable');
  }
});
