'use strict';
/* Loads campaign-api's own modules out of a (patched COPY of the) bundle so the
 * tests run the real code. Read-only: the production bundle is copied, never
 * written. npm packages come from campaign-api's node_modules. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');

const APP = process.env.MCM_APP || '/var/www/prod/campaign-api';
const BUNDLE = process.env.MCM_BUNDLE || path.join(APP, 'dist/src/index.js');
const HELPER_ABS = path.join(APP, 'dist/mcm-campaign-pacing-v2.cjs');
const LOCAL_HELPER = path.join(__dirname, '..', 'mcm-campaign-pacing-v2.cjs');
const PATCHER = path.join(__dirname, '..', 'patch_bundle.py');
const MARK = 'MCM_CAMPAIGN_PACING_V2';

let appRequire = null;
try {
  appRequire = createRequire(path.join(APP, 'package.json'));
  appRequire.resolve('joi');
  appRequire.resolve('express');
  appRequire.resolve('mongoose');
} catch {
  appRequire = null;
}
const haveBundle = fs.existsSync(BUNDLE);
const skip = !haveBundle || !appRequire ? 'no campaign-api bundle / node_modules here' : false;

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

let cached = null;
/** { patched, original } module maps; original is null when the live bundle already carries the patch. */
const bundles = () => {
  if (cached) return cached;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-pacing-v2-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  const patchedFile = path.join(dir, 'index.js');
  fs.copyFileSync(BUNDLE, patchedFile);
  const live = fs.readFileSync(BUNDLE, 'utf8');
  if (!live.includes(MARK)) execFileSync('python3', [PATCHER, patchedFile, HELPER_ABS, '--apply'], { stdio: 'pipe' });
  cached = { patched: loadModules(patchedFile), original: live.includes(MARK) ? null : loadModules(BUNDLE), patchedFile };
  return cached;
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

/**
 * boot(mods, { real: Set|null, externals }) -> require(id)
 *   real       in-bundle module ids to run for real (null = all); the rest are stubs
 *   externals  overrides by id (in-bundle or npm)
 */
const boot = (mods, { real = null, externals = {}, helperOverride = null } = {}) => {
  const nodeRequire = (p) => {
    if (p === HELPER_ABS) return helperOverride || require(LOCAL_HELPER);
    if (/^\/var\/www\/prod\/campaign-api\/dist\/mcm-/.test(p)) return { register: () => {} };
    return appRequire(p);
  };
  const cache = {};
  const req = (id) => {
    if (id in externals) return externals[id];
    if (cache[id]) return cache[id].exports;
    if (!(id in mods)) {
      if (id.startsWith('./')) return stub();
      return appRequire(id);
    }
    if (real && !real.has(id)) return stub();
    const module = { exports: {} };
    cache[id] = module;
    new Function('module', 'exports', '__webpack_require__', 'require', '__dirname', mods[id]).call(module.exports, module, module.exports, req, nodeRequire, path.join(APP, 'dist/src'));
    return module.exports;
  };
  return req;
};

module.exports = { APP, BUNDLE, HELPER_ABS, LOCAL_HELPER, PATCHER, MARK, skip, appRequire, bundles, boot, stub, loadModules };
