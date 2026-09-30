#!/usr/bin/env node
/* C4: does the deployed office-policy write path actually commit a row?
 *
 * This runs the REAL compiled SitePolicyService.js out of a default-api dist
 * against a throwaway MySQL carrying the live DDL. It reimplements nothing, so
 * a pass here is a statement about the bytes the API is running, not about a
 * reconstruction of them.
 *
 * The one thing it never does is touch a live database. Point --mysql at a
 * throwaway only; the script refuses anything whose database name is not
 * prefixed with a throwaway marker.
 *
 *   node prove-office-policy-save.js \
 *     --dist /var/www/prod/default-api/dist \
 *     --mysql mysql://root:pw@127.0.0.1:33306/c4repro_mycountrymobile_db
 *
 * What it proves, with its controls:
 *   1  a first save commits a row that survives, plus its history and outbox rows
 *   2  a second save versions it
 *   3  CONTROL a stale version is refused 409 and burns no auto-increment id
 *   4  CONTROL an office outside the company is refused 404
 *   5  CONTROL a key the office contract does not own is refused 400
 * An allocated id with no row is what a rolled-back transaction leaves behind,
 * so every step prints the table's AUTO_INCREMENT before and after.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const dist = path.resolve(arg('dist', '/var/www/prod/default-api/dist'));
const uri = arg('mysql', '');
if (!uri) throw new Error('--mysql is required');
const parsed = new URL(uri);
const dbName = parsed.pathname.replace(/^\//, '');
if (!/^(c4repro|throwaway|test)_/.test(dbName)) {
  throw new Error(`refusing to run against "${dbName}": name a throwaway database (c4repro_*, throwaway_*, test_*)`);
}

const service = path.join(dist, 'services/SitePolicyService.js');
for (const file of [service, path.join(dist, 'services/policyRegistry.js'), path.join(dist, 'services/sitePolicyEvent.js')]) {
  if (!fs.existsSync(file)) throw new Error(`not found: ${file}`);
}

/* sequelize comes from the service's own install, not from this repo. */
const modulesRoot = path.resolve(arg('modules', path.dirname(dist)));
const { Sequelize, QueryTypes } = require(require.resolve('sequelize', { paths: [modulesRoot, dist] }));
const sequelize = new Sequelize(dbName, parsed.username, decodeURIComponent(parsed.password), {
  host: parsed.hostname,
  port: Number(parsed.port || 3306),
  dialect: 'mysql',
  logging: false,
});

/* The service requires ../config/database. Serve our throwaway handle in its
   place and let every other require resolve normally inside the dist. */
const resolveFilename = Module._resolveFilename;
const fake = path.join(dist, 'config/__c4_database.js');
Module._resolveFilename = function (request, parent, ...rest) {
  if (/config\/database$/.test(request)) return fake;
  return resolveFilename.call(this, request, parent, ...rest);
};
require.cache[fake] = { id: fake, filename: fake, loaded: true, exports: { sequelize, default: sequelize } };

const SitePolicyService = require(service).default;

const COMPANY = '22222222-2222-4222-8222-222222222222';
const SITE = '11111111-1111-4111-8111-111111111111';
const WEEK = {
  monday: { open: true, start: '10:00', end: '23:00', is_checked: false },
  tuesday: { open: true, start: '10:00', end: '23:00', is_checked: false },
  wednesday: { open: true, start: '10:00', end: '23:00', is_checked: false },
  thursday: { open: true, start: '10:00', end: '23:00', is_checked: false },
  friday: { open: true, start: '10:00', end: '23:00', is_checked: false },
  saturday: { open: false, start: '', end: '', is_checked: false },
  sunday: { open: false, start: '', end: '', is_checked: false },
};
/* Exactly what office-policy.tsx posts: settingsInitialState.operational_hours
   with `regional` stripped by sectionValue(), plus the two policy flags. */
const SCREEN_PAYLOAD = { override: true, type: 'weekly', value: WEEK, apply: true, locked: false };

const one = async (sql) => (await sequelize.query(sql, { type: QueryTypes.SELECT }))[0];

/* The auto-increment counter, read so that it actually moves.
 *
 * On MySQL 8 `information_schema.tables.auto_increment` is a CACHED statistic,
 * refreshed only when `information_schema_stats_expiry` (default 86400s)
 * expires. Reading it without setting that to 0 returns a value that does not
 * change, which is how two refusal controls here passed in a run where two ids
 * were in fact burned. `SHOW TABLE STATUS` is read as well, and the two must
 * agree - if they ever disagree the harness says so rather than picking one. */
const nextIdOf = async (table) => {
  await sequelize.query('SET SESSION information_schema_stats_expiry = 0');
  const schema = Number((await one(
    `select auto_increment a from information_schema.tables where table_schema='${dbName}' and table_name='${table}'`)).a);
  const status = Number((await one(`show table status like '${table}'`)).Auto_increment);
  if (schema !== status) {
    throw new Error(`the two counter readings disagree for ${table}: information_schema ${schema} vs SHOW TABLE STATUS ${status}`);
  }
  return schema;
};

const counters = async () => ({
  sections: Number((await one('select count(*) c from site_policy_sections')).c),
  history: Number((await one('select count(*) c from site_policy_history')).c),
  outbox: Number((await one('select count(*) c from domain_outbox')).c),
  nextId: await nextIdOf('site_policy_sections'),
});

const results = [];
const check = (name, ok) => { results.push([name, !!ok]); console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${name}`); };

const attempt = async (input) => {
  const before = await counters();
  let ok = false; let error = null; let row = null; let changed = false;
  try {
    const r = await SitePolicyService.save(input);
    ok = true; row = r.row; changed = r.changed;
  } catch (e) { error = e; }
  const after = await counters();
  return { before, after, ok, error, row, changed,
    burnedAnId: after.nextId > before.nextId && after.sections === before.sections };
};

(async () => {
  console.log(`\n  dist   ${dist}`);
  console.log(`  db     ${dbName} on ${parsed.hostname}:${parsed.port}`);
  console.log(`  sql_mode ${(await one('select @@sql_mode m')).m}\n`);
  check('CONTROL the office row the save needs is present',
    !!(await one(`select uuid from sites where uuid='${SITE}'`)));

  /* HARNESS SELF-TEST, before anything is claimed from this counter.
   *
   * "The counter did not move" is only evidence if the counter CAN move. This
   * burns two ids on purpose - an insert inside a transaction that is rolled
   * back is exactly what a refused save leaves behind - and requires the
   * reading to go up by two while the row count stays put. If this fails,
   * every later "burns no id" check below is worthless and the run stops. */
  {
    const before = await counters();
    for (let i = 0; i < 2; i += 1) {
      const tx = await sequelize.transaction();
      try {
        await sequelize.query(
          `insert into site_policy_sections (uuid, company_uuid, site_uuid, section, settings, version, created_at, updated_at)
           values (uuid(), '${COMPANY}', '${SITE}', 'recording', '{}', 1, now(), now())`,
          { transaction: tx });
        await tx.rollback();
      } catch (e) { await tx.rollback().catch(() => {}); }
    }
    const after = await counters();
    check('SELF-TEST the id counter is read uncached, so it moves when ids are burned',
      after.nextId === before.nextId + 2);
    check('SELF-TEST and the rolled-back rows really are absent',
      after.sections === before.sections);
    if (after.nextId !== before.nextId + 2) {
      console.error(`\n  ABORT: the counter read ${before.nextId} -> ${after.nextId} after burning 2 ids.`);
      console.error('  Every "burns no id" assertion below would pass whatever happened.');
      await sequelize.close();
      process.exit(2);
    }
  }

  const first = await attempt({ companyUuid: COMPANY, siteUuid: SITE, section: 'operational_hours',
    settings: SCREEN_PAYLOAD, expectedVersion: 0, actorUuid: '33333333-3333-4333-8333-333333333333', actorName: 'Proof Admin' });
  check('1 a first save commits', first.ok && first.changed && first.row.version === 1);
  check('1 the row survives the transaction', first.after.sections === first.before.sections + 1);
  check('1 a history row was written', first.after.history === first.before.history + 1);
  check('1 an outbox event was written', first.after.outbox === first.before.outbox + 1);
  check('1 no id was burned without a row', !first.burnedAnId);
  if (!first.ok) console.log('      the save threw:', first.error && first.error.message,
    first.error && first.error.parent ? `(${first.error.parent.code} ${first.error.parent.sqlMessage})` : '');

  const second = await attempt({ companyUuid: COMPANY, siteUuid: SITE, section: 'operational_hours',
    settings: Object.assign({}, SCREEN_PAYLOAD, { type: '24_hours' }), expectedVersion: 1,
    actorUuid: '33333333-3333-4333-8333-333333333333', actorName: 'Proof Admin' });
  check('2 a second save versions the same row', second.ok && second.row.version === 2 && second.after.sections === 1);

  /* Each refusal asserts three separate things, and would fail if the refusal
     did not happen: the SPECIFIC error, that no row appeared, and that no
     auto-increment id was allocated. The third is only meaningful because of
     the self-test above. */
  const refusal = (n, what, outcome, status, needle) => {
    const body = JSON.stringify((outcome.error && outcome.error.data) || '') +
      String((outcome.error && outcome.error.message) || '');
    check(`${n} CONTROL ${what} is refused ${status}`,
      !outcome.ok && outcome.error && outcome.error.status === status);
    check(`${n} CONTROL and the message names ${needle}`, body.indexOf(needle) > -1);
    check(`${n} CONTROL and no row appeared`, outcome.after.sections === outcome.before.sections);
    check(`${n} CONTROL and no history or outbox row appeared`,
      outcome.after.history === outcome.before.history &&
      outcome.after.outbox === outcome.before.outbox);
    check(`${n} CONTROL and no auto-increment id was burned`,
      outcome.after.nextId === outcome.before.nextId);
  };

  const stale = await attempt({ companyUuid: COMPANY, siteUuid: SITE, section: 'operational_hours',
    settings: SCREEN_PAYLOAD, expectedVersion: 0, actorUuid: null, actorName: null });
  refusal(3, 'a stale version', stale, 409, 'version');

  const foreign = await attempt({ companyUuid: COMPANY, siteUuid: '99999999-9999-4999-8999-999999999999',
    section: 'operational_hours', settings: SCREEN_PAYLOAD, expectedVersion: 0, actorUuid: null, actorName: null });
  refusal(4, 'an office outside the company', foreign, 404, 'Office could not be found');

  const forbidden = await attempt({ companyUuid: COMPANY, siteUuid: SITE, section: 'operational_hours',
    settings: { type: 'weekly', value: WEEK, regional: { timezone: { value: 'UTC' } }, apply: true },
    expectedVersion: 2, actorUuid: null, actorName: null });
  refusal(5, 'a regional block the office contract does not own', forbidden, 400, 'regional');

  /* C13: the same office API must accept routing_options once the registry
     patch is on, and go on refusing regional. Skipped, loudly, on an unpatched
     dist - a silent skip is how an untested path gets called tested. */
  const registrySrc = fs.readFileSync(path.join(dist, 'services/policyRegistry.js'), 'utf8');
  if (registrySrc.indexOf('"routing_options"') > -1) {
    const routed = await attempt({ companyUuid: COMPANY, siteUuid: SITE, section: 'operational_hours',
      settings: Object.assign({}, SCREEN_PAYLOAD, {
        routing_options: { closed: { first_action: 'RING_OPERATORS', operators: ['701'] } },
      }),
      expectedVersion: 2, actorUuid: '33333333-3333-4333-8333-333333333333', actorName: 'Proof Admin' });
    check('6 with the C13 registry patch an office may save routing_options',
      routed.ok && routed.row && routed.row.version === 3);
    check('6 and it is stored, not dropped',
      routed.ok && JSON.stringify(routed.row.settings || '').indexOf('routing_options') > -1);
  } else {
    console.log('    SKIP  6 routing_options: this dist has no C13 registry patch on it');
  }

  /* Two saves, plus a third only when the C13 registry patch is present. Every
     refusal in between must have left the table alone. */
  const expectedVersion = registrySrc.indexOf('"routing_options"') > -1 ? 3 : 2;
  const survivors = await sequelize.query('select section, version from site_policy_sections', { type: QueryTypes.SELECT });
  check(`the table ends with exactly one surviving row at version ${expectedVersion}`,
    survivors.length === 1 && Number(survivors[0].version) === expectedVersion);

  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n  ${results.length - failed} passed, ${failed} failed`);
  await sequelize.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('HARNESS FAILED', e); process.exit(2); });
