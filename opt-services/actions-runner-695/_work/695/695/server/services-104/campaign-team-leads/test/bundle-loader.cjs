'use strict';
/* Loads campaign-api's own modules (and contact-api's upload worker) out of a
 * patched COPY of the bundle, so the tests run the real code. Read-only: the
 * production bundles are copied, never written. npm packages come from each
 * service's own node_modules.
 *
 *   MCM_BUNDLE=<file>   use this campaign-api bundle instead of the live one
 *                       (orders.test.cjs points it at a copy that already
 *                       carries MCM_CAMPAIGN_RULES_V1)
 *   MCM_WORKER=<file>   the same for contact-api's worker bundle
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');

const APP = process.env.MCM_APP || '/var/www/prod/campaign-api';
const BUNDLE = process.env.MCM_BUNDLE || path.join(APP, 'dist/src/index.js');
const CONTACT_APP = process.env.MCM_CONTACT_APP || '/var/www/prod/contact-api';
const WORKER = process.env.MCM_WORKER || path.join(CONTACT_APP, 'dist/src/queues/workers/index.js');
const HELPER_ABS = path.join(APP, 'dist/mcm-campaign-team-leads.cjs');
const CONTACT_HELPER_ABS = path.join(CONTACT_APP, 'dist/mcm-campaign-team-leads.cjs');
const LOCAL_HELPER = path.join(__dirname, '..', 'mcm-campaign-team-leads.cjs');
const PATCHER = path.join(__dirname, '..', 'patch_bundle.py');
const WORKER_PATCHER = path.join(__dirname, '..', 'patch_contact_worker.py');
const RULES_HELPER_ABS = path.join(APP, 'dist/mcm-campaign-rules.cjs');
const RULES_LOCAL = path.join(__dirname, '..', '..', 'campaign-rules', 'mcm-campaign-rules.cjs');
const MARK = 'MCM_CAMPAIGN_TEAM_LEADS_V1';

const resolver = (app, ...pkgs) => {
  try {
    const r = createRequire(path.join(app, 'package.json'));
    pkgs.forEach((p) => r.resolve(p));
    return r;
  } catch {
    return null;
  }
};
const appRequire = resolver(APP, 'joi', 'express', 'mongoose', 'moment-timezone');
const contactRequire = resolver(CONTACT_APP, 'mongoose', 'csv-parser', 'xlsx');
const skip = !fs.existsSync(BUNDLE) || !appRequire ? 'no campaign-api bundle / node_modules here' : false;
const skipWorker = !fs.existsSync(WORKER) || !contactRequire ? 'no contact-api worker bundle / node_modules here' : false;

const loadModules = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  const mods = {};
  const head = '/***/ "';
  let pos = 0;
  for (;;) {
    const h = text.indexOf(head, pos);
    if (h < 0) break;
    const nameEnd = text.indexOf('"', h + head.length);
    const name = text.slice(h + head.length, nameEnd);
    const next = text.indexOf(head, nameEnd);
    const limit = next >= 0 ? next : text.length;
    const e = text.indexOf('eval("', nameEnd);
    if (e >= 0 && e < limit) {
      const i = e + 5;
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === '"') break;
        j += 1;
      }
      mods[name] = JSON.parse(text.slice(i, j + 1));
    }
    pos = nameEnd;
  }
  return mods;
};

/* Temp folders this run made, removed when it ends. */
const made = [];
process.on('exit', () => made.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } }));
const tmpDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const tmpCopy = (src, prefix) => {
  const dir = tmpDir(prefix);
  const file = path.join(dir, path.basename(src));
  fs.copyFileSync(src, file);
  return file;
};

let cached = null;
/** { patched, original, base } module maps; original is null when the bundle already carries this patch. */
const bundles = () => {
  if (cached) return cached;
  const live = fs.readFileSync(BUNDLE, 'utf8');
  const patchedFile = tmpCopy(BUNDLE, 'mcm-team-');
  if (!live.includes(MARK)) execFileSync('python3', [PATCHER, patchedFile, HELPER_ABS, '--apply'], { stdio: 'pipe' });
  cached = {
    patched: loadModules(patchedFile),
    original: live.includes(MARK) ? null : loadModules(BUNDLE),
    patchedFile,
    rules: live.includes('MCM_CAMPAIGN_RULES_V1'),
  };
  return cached;
};

let cachedWorker = null;
const workerBundles = () => {
  if (cachedWorker) return cachedWorker;
  const live = fs.readFileSync(WORKER, 'utf8');
  const patchedFile = tmpCopy(WORKER, 'mcm-team-worker-');
  if (!live.includes(MARK)) execFileSync('python3', [WORKER_PATCHER, patchedFile, CONTACT_HELPER_ABS, '--apply'], { stdio: 'pipe' });
  cachedWorker = { patched: loadModules(patchedFile), original: live.includes(MARK) ? null : loadModules(WORKER), patchedFile };
  return cachedWorker;
};

/** A do-nothing stand-in for a module the test does not exercise. */
const stub = () => {
  const target = function stubFn() {};
  const p = new Proxy(target, {
    get: (_, k) => (typeof k === 'symbol' || k === 'then' ? undefined : k === 'prototype' ? {} : p),
    apply: () => p,
    construct: () => p,
  });
  return p;
};

const makeBoot = (npmRequire, distSrc, helpers) => (mods, { real = null, externals = {}, helperOverride = null } = {}) => {
  const nodeRequire = (p) => {
    if (helpers[p]) return helperOverride || require(helpers[p]);
    if (/\/dist\/mcm-[^/]+\.cjs$/.test(p)) return stub();
    return npmRequire(p);
  };
  const cache = {};
  const req = (id) => {
    if (id in externals) return externals[id];
    if (cache[id]) return cache[id].exports;
    if (!(id in mods)) {
      if (id.startsWith('./')) return stub();
      return npmRequire(id);
    }
    if (real && !real.has(id)) return stub();
    const module = { exports: {} };
    cache[id] = module;
    new Function('module', 'exports', '__webpack_require__', 'require', '__dirname', mods[id]).call(module.exports, module, module.exports, req, nodeRequire, distSrc);
    return module.exports;
  };
  return req;
};

const campaignHelpers = { [HELPER_ABS]: LOCAL_HELPER };
if (fs.existsSync(RULES_LOCAL)) campaignHelpers[RULES_HELPER_ABS] = RULES_LOCAL;
const boot = appRequire ? makeBoot(appRequire, path.join(APP, 'dist/src'), campaignHelpers) : null;
const bootWorker = contactRequire ? makeBoot(contactRequire, path.join(CONTACT_APP, 'dist/src/queues/workers'), { [CONTACT_HELPER_ABS]: LOCAL_HELPER }) : null;

module.exports = {
  APP, BUNDLE, WORKER, HELPER_ABS, CONTACT_HELPER_ABS, LOCAL_HELPER, PATCHER, WORKER_PATCHER, MARK,
  skip, skipWorker, appRequire, contactRequire, bundles, workerBundles, boot, bootWorker, stub, loadModules, tmpCopy, tmpDir,
};
