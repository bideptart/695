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
const counters = async () => ({
  sections: Number((await one('select count(*) c from site_policy_sections')).c),
  history: Number((await one('select count(*) c from site_policy_history')).c),
  outbox: Number((await one('select count(*) c from domain_outbox')).c),
  nextId: Number((await one(`select auto_increment a from information_schema.tables where table_schema='${dbName}' and table_name='site_policy_sections'`)).a),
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

  const stale = await attempt({ companyUuid: COMPANY, siteUuid: SITE, section: 'operational_hours',
    settings: SCREEN_PAYLOAD, expectedVersion: 0, actorUuid: null, actorName: null });
  check('3 CONTROL a stale version is refused 409', !stale.ok && stale.error.status === 409);
  check('3 CONTROL and burns no id', !stale.burnedAnId && stale.after.nextId === stale.before.nextId);

  const foreign = await attempt({ companyUuid: COMPANY, siteUuid: '99999999-9999-4999-8999-999999999999',
    section: 'operational_hours', settings: SCREEN_PAYLOAD, expectedVersion: 0, actorUuid: null, actorName: null });
  check('4 CONTROL an office outside the company is refused 404', !foreign.ok && foreign.error.status === 404);

  const forbidden = await attempt({ companyUuid: COMPANY, siteUuid: SITE, section: 'operational_hours',
    settings: { type: 'weekly', value: WEEK, regional: { timezone: { value: 'UTC' } }, apply: true },
    expectedVersion: 2, actorUuid: null, actorName: null });
  check('5 CONTROL the office contract refuses a regional block', !forbidden.ok && forbidden.error.status === 400);
  check('5 CONTROL and says which key it refused',
    !!(forbidden.error && forbidden.error.data && String(JSON.stringify(forbidden.error.data)).indexOf('regional') > -1));

  const survivors = await sequelize.query('select section, version from site_policy_sections', { type: QueryTypes.SELECT });
  check('the table ends with exactly one surviving row at version 2',
    survivors.length === 1 && Number(survivors[0].version) === 2);

  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n  ${results.length - failed} passed, ${failed} failed`);
  await sequelize.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('HARNESS FAILED', e); process.exit(2); });
