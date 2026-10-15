'use strict';
/*
 * MCM_CAMPAIGN_TARGETED_V1 - the dialer's live board (campaign-api's real
 * CampaignLiveState, run from a patched COPY of the bundle) names the agent a
 * campaign lead was offered to and bridged to, as the switch's ring-all path
 * reports it (member-offered with agent_extensions / agent_names, a
 * queue-call-bridge naming nobody) - 15 Oct 2026, lead ...b78 for 8706.
 *
 * The copy starts from a bundle WITHOUT the marker: the live one when it is
 * not patched yet, else the newest index.js.bak-targeted-* without it.
 * Skipped when there is no bundle (e.g. on a laptop).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');

const APP = process.env.MCM_APP || '/var/www/prod/campaign-api';
const LIVE = process.env.MCM_BUNDLE || path.join(APP, 'dist/src/index.js');
const PATCHER = path.join(__dirname, '..', 'patch_dialer_board.py');
const MARK = 'MCM_CAMPAIGN_TARGETED_V1';
const LIVE_STATE = './src/services/dialer/CampaignLiveState.ts';

const baseBundle = () => {
  if (!fs.existsSync(LIVE)) return null;
  if (!fs.readFileSync(LIVE, 'utf8').includes(MARK)) return LIVE;
  const dir = path.dirname(LIVE);
  const backups = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(path.basename(LIVE) + '.bak-targeted-'))
    .map((f) => path.join(dir, f))
    .filter((f) => !fs.readFileSync(f, 'utf8').includes(MARK))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return backups[0] || null;
};
const BASE = baseBundle();
const skip = BASE ? false : 'no unpatched campaign-api bundle here';

const loadModules = (file) => {
  const mods = {};
  let name = null;
  for (const ln of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\/\*\*\*\/ "([^"]+)"/.exec(ln);
    if (m) {
      name = m[1];
      continue;
    }
    if (name && ln.startsWith('eval("')) {
      const s = ln.slice(5);
      let j = 1;
      while (j < s.length) {
        if (s[j] === '\\') {
          j += 2;
          continue;
        }
        if (s[j] === '"') break;
        j += 1;
      }
      mods[name] = JSON.parse(s.slice(0, j + 1));
      name = null;
    }
  }
  return mods;
};

/* A tiny webpack runtime: the dialer's own modules; packages (moment) from
   campaign-api's own node_modules, read only. */
let appRequire = null;
try {
  appRequire = createRequire(path.join(APP, 'package.json'));
} catch {
  appRequire = null;
}
const runtime = (mods) => {
  const cache = {};
  const req = (name) => {
    if (cache[name]) return cache[name].exports;
    if (!(name in mods)) {
      if (appRequire && !name.startsWith('./')) return appRequire(name);
      throw new Error('module not in the bundle: ' + name);
    }
    const module = { exports: {} };
    cache[name] = module;
    // eslint-disable-next-line no-new-func
    new Function('module', 'exports', '__webpack_require__', mods[name])(module, module.exports, req);
    return module.exports;
  };
  return req;
};

let built = null;
const bundles = () => {
  if (!built) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-targeted-'));
    const copy = path.join(dir, 'index.js');
    fs.copyFileSync(BASE, copy);
    execFileSync('python3', [PATCHER, copy, '--apply'], { stdio: 'pipe' });
    built = { patched: runtime(loadModules(copy)), original: runtime(loadModules(BASE)) };
  }
  return built;
};

const board = (req) => {
  const { CampaignLiveState } = req(LIVE_STATE);
  const state = new CampaignLiveState({ _id: '6ad0614a7e1b8fc902162b69', name: 'Test Progressive Campaign 3' });
  state.addDial({
    sipCallId: '6bd50aae-6627-4c93-aa03-aeeab4a622db',
    campaignNumberId: '6ad0614a7e1b8fc902162b78',
    contactName: 'Umar Ansari',
    phone: '919004583988',
    reservedAgent: '8706@1788355756574.mycountrymobile.com',
    reservedAgentName: 'Neel Sahani',
    reservedCallId: '6bd50aae-6627-4c93-aa03-aeeab4a622db',
  });
  return state;
};
const SIP = { sip_call_id: '6bd50aae-6627-4c93-aa03-aeeab4a622db', call_uuid: 'eee9d159-627a-411a-8b99-639e53e4c945' };
const row = (state) => state.snapshot().calls.rows[0];

test('before the patch: a one-agent ring-all offer and its bridge name nobody', { skip }, () => {
  const state = board(bundles().original);
  state.applyEvent('call-answered', SIP, 2);
  state.applyEvent('member-offered', { ...SIP, agent_names: 'Neel Sahani', agent_extensions: '8706', strategy: 'ring-all', agent_count: '1' }, 2);
  state.applyEvent('queue-call-bridge', { ...SIP, agent_name: '', agent_extension: '' }, 2);
  const r = row(state);
  assert.equal(r.status, 'talking');
  assert.equal(r.agentExtension, null);
  assert.equal(r.answeredBy, null);
});

test('after: the board says 8706 / Neel Sahani was offered it and is talking to the lead', { skip }, () => {
  const state = board(bundles().patched);
  state.applyEvent('call-answered', SIP, 2);
  state.applyEvent('member-offered', { ...SIP, agent_names: 'Neel Sahani', agent_extensions: '8706', strategy: 'ring-all', agent_count: '1' }, 2);
  let r = row(state);
  assert.equal(r.status, 'offering');
  assert.equal(r.agentExtension, '8706');
  assert.equal(r.offeredTo, '8706');
  assert.equal(r.offeredToName, 'Neel Sahani');
  state.applyEvent('queue-call-bridge', { ...SIP, agent_name: '', agent_extension: '' }, 2);
  r = row(state);
  assert.equal(r.status, 'talking');
  assert.equal(r.agentExtension, '8706');
  assert.equal(r.agentName, 'Neel Sahani');
  assert.equal(r.answeredBy, '8706');
  assert.equal(r.reservedAgent, '8706@1788355756574.mycountrymobile.com');
});

test('after: an offer to several agents at once is read exactly as before', { skip }, () => {
  const state = board(bundles().patched);
  state.applyEvent('member-offered', { ...SIP, agent_names: 'Neel Sahani,hamza user', agent_extensions: '8706,1000', agent_count: '2' }, 2);
  const r = row(state);
  assert.equal(r.status, 'offering');
  assert.equal(r.agentExtension, null);
});

test('after: a singular agent_extension still wins', { skip }, () => {
  const state = board(bundles().patched);
  state.applyEvent('member-offered', { ...SIP, agent_name: 'hamza user', agent_extension: '1000', agent_extensions: '8706' }, 2);
  const r = row(state);
  assert.equal(r.agentExtension, '1000');
  assert.equal(r.agentName, 'hamza user');
});

test('after: the next one-agent offer (fallback) names the new agent', { skip }, () => {
  const state = board(bundles().patched);
  state.applyEvent('member-offered', { ...SIP, agent_names: 'Neel Sahani', agent_extensions: '8706' }, 2);
  state.applyEvent('bridge-failed', { ...SIP, agent_extension: '8706', agent_name: 'Neel Sahani' }, 2);
  state.applyEvent('member-offered', { ...SIP, agent_names: 'hamza user', agent_extensions: '1000' }, 2);
  const r = row(state);
  assert.equal(r.agentExtension, '1000');
  assert.equal(r.agentName, 'hamza user');
});

test('the patcher refuses a bundle it was not written for, and reverts byte for byte', { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-targeted-rt-'));
  const copy = path.join(dir, 'index.js');
  fs.copyFileSync(BASE, copy);
  const before = fs.readFileSync(copy);
  for (const mode of ['--check', '--apply', '--apply', '--revert', '--revert']) {
    execFileSync('python3', [PATCHER, copy, mode], { stdio: 'pipe' });
  }
  assert.ok(before.equals(fs.readFileSync(copy)));
  fs.writeFileSync(copy, before.toString('utf8').replace('call.offeredTo = call.agentExtension || call.offeredTo;', 'call.offeredTo = call.offeredTo;'));
  assert.throws(() => execFileSync('python3', [PATCHER, copy, '--apply'], { stdio: 'pipe' }));
  assert.ok(!fs.readFileSync(copy, 'utf8').includes(MARK));
});
