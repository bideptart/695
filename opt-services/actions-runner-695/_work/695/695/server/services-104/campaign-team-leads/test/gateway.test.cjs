'use strict';
/* MCM_CAMPAIGN_TEAM_LEADS_V1 - the gateway router (default-api campaignRoute.js),
 * patched on a temp copy and RUN: express from default-api, every module the
 * router requires replaced by a small stand-in in the temp folder. Each new
 * route must be signed-in, reach campaign-api under its own name with the
 * body and identity, and pass campaign-api's refusal status through. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { tmpDir } = require('./bundle-loader.cjs');

const GW = process.env.MCM_GATEWAY || '/var/www/prod/default-api/dist/routers/campaignRoute.js';
const EXPRESS = '/var/www/prod/default-api/node_modules/express';
const PATCHER = path.join(__dirname, '..', 'patch_gateway.py');
const MARK = 'MCM_CAMPAIGN_TEAM_LEADS_V1';
const skip = fs.existsSync(GW) && fs.existsSync(EXPRESS) ? false : 'no default-api here';
const ROUTES = ['members/update', 'members/move', 'members/join-self', 'lead/reset-attempts', 'lead/assign', 'lead/callback', 'lead/call-now', 'lead/campaign-state', 'import/list', 'dnc/prevented-today'];

const stubs = {
  'helpers/responseHelper.js': 'exports.catchErrors = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);',
  'middlewares/AuthMiddleware.js': 'module.exports = { __esModule: true, default: (req, res, next) => { if (!req.headers.authorization) return res.status(401).json({ success: false }); req.auth = { uuid: "u-sup", company_uuid: "co-1" }; next(); } };',
  'middlewares/upload.js': 'exports.upload = { single: () => (req, res, next) => next() };',
  'controllers/Campaign/campaignController.js': 'class CampaignController { constructor() { return new Proxy({}, { get: (_, k) => (req, res) => res.status(200).json({ original: String(k) }) }); } } exports.CampaignController = CampaignController;',
  'helpers/DialTierGuard.js': 'exports.dialTierGuard = () => (req, res, next) => next();',
  'models/Plan.js': 'module.exports = { __esModule: true, default: {} };',
  'base/ResponseModel.js': 'class ResponseModel { constructor(o) { Object.assign(this, o); } } exports.ResponseModel = ResponseModel;',
  'services/CampaignApiService.js': [
    'class CampaignApiError extends Error { constructor(statusCode, message) { super(message); this.statusCode = statusCode; this.service = "campaign-api"; } }',
    'const calls = [];',
    'const CampaignApiService = { calls, callCampaignApi: async (name, method, body, auth) => { calls.push({ name, method, body, auth });',
    '  if (body && body.refuse) throw new CampaignApiError(body.refuse, "refused " + name);',
    '  return { data: { success: true, data: { result: { forwarded: name } } } }; } };',
    'module.exports = { CampaignApiService, CampaignApiError };',
  ].join('\n'),
};

const build = (patchedText) => {
  const dir = tmpDir('mcm-team-gw-');
  for (const [rel, text] of Object.entries(stubs)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  fs.mkdirSync(path.join(dir, 'node_modules'), { recursive: true });
  fs.symlinkSync(EXPRESS, path.join(dir, 'node_modules', 'express'));
  fs.mkdirSync(path.join(dir, 'routers'));
  fs.writeFileSync(path.join(dir, 'routers', 'campaignRoute.js'), patchedText);
  return dir;
};

test('gateway: the ten routes are forwarded by name, signed in, with the refusal status passed through; the rest unchanged', { skip }, async () => {
  const copy = path.join(tmpDir('mcm-team-gwc-'), 'campaignRoute.js');
  fs.copyFileSync(GW, copy);
  const original = fs.readFileSync(copy, 'utf8');
  if (!original.includes(MARK)) execFileSync('python3', [PATCHER, copy, '--apply']);
  const dir = build(fs.readFileSync(copy, 'utf8'));
  const express = require(EXPRESS);
  const router = require(path.join(dir, 'routers', 'campaignRoute.js')).default;
  const api = require(path.join(dir, 'services', 'CampaignApiService.js')).CampaignApiService;
  const app = express();
  app.use(express.json());
  app.use('/api/campaign', router);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/campaign/`;
  const post = async (route, body, auth = true) => {
    const res = await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { authorization: 'Bearer x' } : {}) }, body: JSON.stringify(body || {}) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  try {
    for (const r of ROUTES) {
      assert.equal((await post(r, {}, false)).status, 401, r);
      const ok = await post(r, { campaignId: 'c1' });
      assert.equal(ok.status, 200, r);
      assert.equal(ok.json.data.result.forwarded, r);
      const last = api.calls[api.calls.length - 1];
      assert.deepEqual([last.name, last.method, last.body.campaignId, last.auth.uuid], [r, 'POST', 'c1', 'u-sup']);
    }
    const refused = await post('lead/call-now', { refuse: 409 });
    assert.equal(refused.status, 409);
    assert.equal(refused.json.error.message, 'refused lead/call-now');
    assert.equal((await post('members/update', { refuse: 403 })).status, 403);
    /* an existing route still goes to its own controller */
    assert.equal((await post('join/upsert', {})).json.original, 'campaignJoinUpsert');
    assert.equal((await post('compliance/report', {})).json.original, 'complianceReport');
  } finally {
    await new Promise((r) => server.close(r));
  }
  execFileSync('python3', [PATCHER, copy, '--revert']);
  assert.equal(fs.readFileSync(copy, 'utf8').includes(MARK), false);
  if (!original.includes(MARK)) assert.equal(fs.readFileSync(copy, 'utf8'), original, 'revert gives back the identical file');
});
