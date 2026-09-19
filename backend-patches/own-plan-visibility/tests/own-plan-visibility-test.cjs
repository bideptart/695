/* own-plan-bypasses-status: a customer's OWN plan must stay visible to them once it
 * is deactivated, while nobody else's deactivated plan leaks.
 *
 * Runs against a dist TREE. No database, no live API, no network: the Plan model is
 * replaced with an in-memory stub that captures the where-clause the controller built
 * and filters fixture rows through it. The only real dependency is sequelize itself,
 * which is resolved the same way the controller resolves it (from the dist tree's own
 * node_modules), because the Op symbols have to be the SAME symbols the controller used.
 *
 *   node backend-patches/own-plan-visibility/tests/own-plan-visibility-test.cjs <dist dir>
 *
 * Exit 0 = all passed. Exit 1 = something failed, or this dist is not patched.
 */
'use strict';
const path = require('path');
const Module = require('module');

const dist = process.argv[2];
if (!dist) {
  console.log('    usage: node own-plan-visibility-test.cjs <dist dir>');
  process.exit(1);
}
const CONTROLLER = path.join(dist, 'controllers/PlanController.js');

/* Resolve sequelize exactly as the controller will, from inside the dist tree. */
let Sequelize, DataTypes, Op;
try {
  const seqPath = require.resolve('sequelize', { paths: [path.join(dist, 'controllers')] });
  ({ Sequelize, DataTypes, Op } = require(seqPath));
} catch (e) {
  console.log('    FAIL  could not resolve sequelize from the dist tree: ' + e.message);
  console.log('          this test needs the deployment\'s own node_modules beside dist/.');
  process.exit(1);
}

/* ------------------------------------------------------------------ fixtures */
const OWN_UUID = 'plan-legacy-ultimate';
const OTHER_UUID = 'plan-legacy-starter';

const PLANS = [
  { uuid: 'plan-standard', plan_name: 'Business phone Standard', status: 'A', show_on_pricing: 1 },
  { uuid: 'plan-pro', plan_name: 'Business phone Pro', status: 'A', show_on_pricing: 1 },
  { uuid: OWN_UUID, plan_name: 'Legacy Ultimate', status: 'D', show_on_pricing: 0 },
  { uuid: OTHER_UUID, plan_name: 'Legacy Starter', status: 'D', show_on_pricing: 0 },
  { uuid: 'plan-hidden-active', plan_name: 'Hidden Active', status: 'A', show_on_pricing: 0 },
];

/* Companies, keyed by the user uuid a token carries. */
const USERS = {
  'user-acme': { company_uuid: 'co-acme' },
  'user-beta': { company_uuid: 'co-beta' },
  'user-nocompany': { company_uuid: null },
};
const COMPANIES = {
  'co-acme': { uuid: 'co-acme', plan_uuid: OWN_UUID },       // on a DEACTIVATED plan
  'co-beta': { uuid: 'co-beta', plan_uuid: 'plan-standard' }, // on an ACTIVE, sold plan
};

/* ------------------------------------------- a faithful where-clause evaluator */
/* Supports exactly the shapes this controller builds: plain equality, Op.or over an
   array (keys ANDed within an element, elements ORed), Op.and, and Op.like. Anything
   else throws rather than silently passing - a test that quietly ignores a clause it
   does not understand is worse than no test. Its agreement with real Sequelize is
   checked independently by the SQL-shape assertions at the bottom of this file. */
function likeToRegExp(pattern) {
  const escaped = String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('^' + escaped.replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i');
}
function matches(row, where) {
  if (where === null || where === undefined) return true;
  for (const key of Object.keys(where)) {
    const cond = where[key];
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      const syms = Object.getOwnPropertySymbols(cond);
      if (syms.length === 1 && syms[0] === Op.like) {
        if (!likeToRegExp(cond[Op.like]).test(String(row[key]))) return false;
        continue;
      }
      throw new Error('evaluator: unsupported operator object on key ' + key);
    }
    if (String(row[key]) !== String(cond)) return false;
  }
  for (const sym of Object.getOwnPropertySymbols(where)) {
    const val = where[sym];
    if (sym === Op.or) {
      if (!Array.isArray(val)) throw new Error('evaluator: Op.or expects an array');
      if (!val.some((branch) => matches(row, branch))) return false;
    } else if (sym === Op.and) {
      if (!Array.isArray(val)) throw new Error('evaluator: Op.and expects an array');
      if (!val.every((branch) => matches(row, branch))) return false;
    } else {
      throw new Error('evaluator: unsupported symbol operator ' + String(sym));
    }
  }
  return true;
}

/* -------------------------------------------------------- stub the whole tree */
let capturedWhere = null;

const chainable = () => new Proxy(function () {}, {
  get: (t, p) => (p === 'then' ? undefined : chainable()),
  apply: () => chainable(),
});
const def = (v) => ({ __esModule: true, default: v });

class BaseControllerStub {
  sendSuccess(res, message, data) { res.__sent = { ok: true, message, data }; return res.__sent; }
  sendError(res, message) { res.__sent = { ok: false, message }; return res.__sent; }
}

const PlanStub = {
  findAndCountAll: async (opts) => {
    capturedWhere = opts.where;
    const rows = PLANS.filter((r) => matches(r, opts.where));
    return { rows, count: rows.length };
  },
  findOne: async () => null,
};

const STUBS = {
  './BaseController': def(BaseControllerStub),
  '../responses/globalResponse': def({ SUCCESS: 'Success' }),
  '../models/Plan': def(PlanStub),
  '../models/User': def({
    findOne: async (q) => USERS[q.where.uuid] || null,
  }),
  '../models/Company': def({
    findOne: async (q) => COMPANIES[q.where.uuid] || null,
  }),
  '../utils/paginate': {
    paginate: async (_req, sites) => ({ rows: sites.rows, total: sites.count }),
  },
  '../config/database': { sequelize: {} },
  'jsonwebtoken': def({
    verify: (token, secret) => {
      if (secret !== 'test-secret') throw new Error('bad secret');
      if (!String(token).startsWith('good:')) throw new Error('invalid token');
      return { uuid: String(token).slice(5) };
    },
  }),
};

const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (Object.prototype.hasOwnProperty.call(STUBS, request)) return STUBS[request];
  if (request === 'sequelize') return realLoad.apply(this, arguments);
  /* Everything else the controller pulls in at load time - models, helpers, joi,
     stripe, moment - is irrelevant to the list() where-clause. Give it something
     inert rather than dragging real dependencies (and a DB config) into the test. */
  if (request.startsWith('.') || request.startsWith('/')) return def(chainable());
  try { return realLoad.apply(this, arguments); } catch (e) { return def(chainable()); }
};

process.env.JWT_SECRET = 'test-secret';

let PlanController;
try {
  PlanController = realLoad(CONTROLLER, null, false);
} catch (e) {
  console.log('    FAIL  could not load ' + CONTROLLER + ': ' + e.message);
  process.exit(1);
}
Module._load = realLoad;

const Controller = PlanController && (PlanController.default || PlanController);
if (typeof Controller !== 'function') {
  console.log('    FAIL  PlanController did not export a class');
  process.exit(1);
}
const Main = new Controller();

/* -------------------------------------------------------------- the harness */
let pass = 0, fail = 0;
const t = (n, c, extra) => {
  c ? pass++ : fail++;
  console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`);
  if (!c && extra) console.log(`          ${extra}`);
};

const callList = async (token) => {
  capturedWhere = null;
  const req = { body: {}, headers: token ? { authorization: 'Bearer ' + token } : {}, query: {} };
  const res = {};
  await Main.list(req, res);
  const rows = (res.__sent && res.__sent.data && res.__sent.data.rows) || [];
  return { names: rows.map((r) => r.plan_name).sort(), where: capturedWhere };
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  /* 1. anonymous: only what is active AND on the pricing page. */
  const anon = await callList(null);
  t('anonymous caller sees only active + shown plans',
    same(anon.names, ['Business phone Pro', 'Business phone Standard']),
    'got: ' + JSON.stringify(anon.names));

  t('anonymous caller does NOT see a deactivated plan',
    !anon.names.includes('Legacy Ultimate') && !anon.names.includes('Legacy Starter'),
    'got: ' + JSON.stringify(anon.names));

  t('anonymous caller does NOT see an active-but-unsold plan (unchanged behaviour)',
    !anon.names.includes('Hidden Active'),
    'got: ' + JSON.stringify(anon.names));

  /* 2. signed in, sitting on a DEACTIVATED plan: it must come back. */
  const acme = await callList('good:user-acme');
  t('signed-in caller SEES their own deactivated plan',
    acme.names.includes('Legacy Ultimate'),
    'got: ' + JSON.stringify(acme.names) + '  <- unpatched code fails here');

  t('signed-in caller still sees the plans that are for sale',
    acme.names.includes('Business phone Standard') && acme.names.includes('Business phone Pro'),
    'got: ' + JSON.stringify(acme.names));

  /* 3. ...but nobody else's deactivated plan. */
  t('signed-in caller does NOT see someone else\'s deactivated plan',
    !acme.names.includes('Legacy Starter'),
    'got: ' + JSON.stringify(acme.names));

  t('signed-in caller does NOT see someone else\'s active-but-unsold plan',
    !acme.names.includes('Hidden Active'),
    'got: ' + JSON.stringify(acme.names));

  t('signed-in caller on a deactivated plan sees exactly for-sale + their own',
    same(acme.names, ['Business phone Pro', 'Business phone Standard', 'Legacy Ultimate']),
    'got: ' + JSON.stringify(acme.names));

  /* 4. existing behaviour for active plans is unchanged. */
  const beta = await callList('good:user-beta');
  t('signed-in caller on an ACTIVE sold plan sees the same list as before',
    same(beta.names, ['Business phone Pro', 'Business phone Standard']),
    'got: ' + JSON.stringify(beta.names));

  const bad = await callList('rubbish-token');
  t('an invalid token falls back to the public list, never an error',
    same(bad.names, ['Business phone Pro', 'Business phone Standard']),
    'got: ' + JSON.stringify(bad.names));

  const nocompany = await callList('good:user-nocompany');
  t('a user with no company falls back to the public list',
    same(nocompany.names, ['Business phone Pro', 'Business phone Standard']),
    'got: ' + JSON.stringify(nocompany.names));

  /* 5. SQL shape, generated by the REAL sequelize from the clause the controller
        actually built. This is the ground truth for the evaluator above, and it is
        what pins status INSIDE the OR rather than beside it. */
  const s = new Sequelize('db', 'u', 'p', { dialect: 'mysql', logging: false });
  class PlanModel extends require(require.resolve('sequelize', { paths: [path.join(dist, 'controllers')] })).Model {}
  PlanModel.init({
    uuid: { type: DataTypes.STRING(36), primaryKey: true },
    plan_name: DataTypes.STRING,
    status: { type: DataTypes.ENUM('A', 'D'), allowNull: false, defaultValue: 'A' },
    show_on_pricing: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    created_at: DataTypes.DATE, updated_at: DataTypes.DATE, deleted_at: DataTypes.DATE,
  }, { sequelize: s, modelName: 'Plan', tableName: 'plans', timestamps: true, paranoid: true, underscored: true });
  const qg = s.getQueryInterface().queryGenerator;
  const toSql = (where) => qg.selectQuery('plans', Object.assign({ model: PlanModel },
    PlanModel._paranoidClause(PlanModel, { where })), PlanModel);

  const ownSql = toSql(acme.where);
  t('SQL puts status INSIDE the OR, beside show_on_pricing',
    /\(\s*`Plan`\.`status` = 'A' AND `Plan`\.`show_on_pricing` = 1\s*\)\s*OR\s*`Plan`\.`uuid` = '/.test(ownSql),
    'got: ' + ownSql);

  t('SQL does NOT leave status ANDed outside the OR',
    !/\)\s*AND\s*`Plan`\.`status` = 'A'/.test(ownSql),
    'got: ' + ownSql + '  <- unpatched code fails here');

  t('soft-deleted plans stay hidden even from their own customer (paranoid outside the OR)',
    /`Plan`\.`deleted_at` IS NULL AND \(/.test(ownSql),
    'got: ' + ownSql);

  const anonSql = toSql(anon.where);
  t('anonymous SQL is still exactly status = A AND show_on_pricing = 1',
    /`Plan`\.`deleted_at` IS NULL AND \(`Plan`\.`status` = 'A' AND `Plan`\.`show_on_pricing` = 1\)/.test(anonSql),
    'got: ' + anonSql);

  t('exactly one Op.or in the clause (Object.assign overwrites a repeated symbol key)',
    Object.getOwnPropertySymbols(acme.where).filter((x) => x === Op.or).length === 1,
    'symbols: ' + Object.getOwnPropertySymbols(acme.where).map(String).join(','));

  console.log(`\n  ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log('    FAIL  unexpected error: ' + (e && e.stack || e));
  process.exit(1);
});
