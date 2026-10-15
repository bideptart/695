'use strict';
/*
 * MCM_CAMPAIGN_DELIVERY_V1 - esl-manager's transfer helper on a patched COPY
 * of the running build (ESL_APP, default /opt/esl-manager; read only).
 * The helper (`j` in the built file) is cut out of the bundle and run against
 * a fake ESLController, so what it would send to the switch is checked for
 * real, not by reading the text.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const APP = process.env.ESL_APP || '/opt/esl-manager';
const PATCHER = path.join(__dirname, '..', 'patch_esl_transfer.py');
const MARK = 'MCM_CAMPAIGN_DELIVERY_V1';
const LIB = path.join(APP, 'lib', 'index.js');
const SRC = path.join(APP, 'src', 'controllers', 'CallController.ts');
/* The build the patch is written for. Once the live file carries this patch
   (it went on 15 Oct), the tests start from the newest backup taken before it,
   so "apply then revert" still compares against the unpatched build. */
const unpatched = (file) => {
  if (!fs.existsSync(file)) return null;
  if (!fs.readFileSync(file, 'utf8').includes(MARK)) return file;
  const dir = path.dirname(file);
  const base = path.basename(file) + '.bak-delivery-';
  const backups = fs
    .readdirSync(dir)
    .filter((n) => n.startsWith(base))
    .map((n) => path.join(dir, n))
    .filter((f) => !fs.readFileSync(f, 'utf8').includes(MARK))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return backups[0] || null;
};
const LIB_BASE = unpatched(LIB);
const SRC_BASE = unpatched(SRC);
const skip = LIB_BASE ? false : 'no unpatched esl-manager build here';

const made = [];
process.on('exit', () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const copyApp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-esl-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, 'lib'));
  fs.copyFileSync(LIB_BASE, path.join(dir, 'lib', 'index.js'));
  if (SRC_BASE) {
    fs.mkdirSync(path.join(dir, 'src', 'controllers'), { recursive: true });
    fs.copyFileSync(SRC_BASE, path.join(dir, 'src', 'controllers', 'CallController.ts'));
  }
  return dir;
};
const run = (dir, mode) => execFileSync('python3', [PATCHER, dir, mode], { encoding: 'utf8' });

/* The helper as it appears in the bundle: j=async(e,n)=>{ ... },M=new Map */
const cutHelper = (text) => {
  const start = text.indexOf('j=async(e,n)=>{const t=async(t,a)=>');
  assert.ok(start >= 0, 'transfer helper found in the bundle');
  const end = text.indexOf(',M=new Map', start);
  assert.ok(end > start);
  return text.slice(start + 2, end);
};
const runHelper = async (code, payload) => {
  const calls = [];
  const o = { ESLController: { api: async (cmd, arg, fs) => calls.push([cmd, arg, fs]) } };
  const helper = new Function('o', 'return (' + code + ');')(o);
  await helper('lead-uuid', payload);
  return calls;
};

test('as it is today: a transfer to an extension keeps the carrier flag on the lead', { skip }, async () => {
  const text = fs.readFileSync(LIB, 'utf8');
  if (text.includes(MARK)) return; // already patched live: nothing to show
  const calls = await runHelper(cutHelper(text), { type: 'EXTENSION', value: '1000', name: '1000', fsServer: '127.0.0.1' });
  assert.ok(!calls.some(([, arg]) => /sip_h_X-Outbound/.test(arg)));
});

test('patched: Bring to my phone (EXTENSION) unsets sip_h_X-Outbound before the transfer', { skip }, async () => {
  const dir = copyApp();
  run(dir, '--apply');
  const text = fs.readFileSync(path.join(dir, 'lib', 'index.js'), 'utf8');
  execFileSync('node', ['--check', path.join(dir, 'lib', 'index.js')]);
  const calls = await runHelper(cutHelper(text), { type: 'EXTENSION', value: '1000', name: 'hamza', fsServer: '127.0.0.1' });
  const last = calls[calls.length - 1];
  assert.deepEqual(last, ['uuid_setvar', 'lead-uuid sip_h_X-Outbound', '127.0.0.1']);
  /* the variables it set before are unchanged */
  assert.deepEqual(calls.slice(0, 7).map(([, arg]) => arg.split(' ')[1]), ['forward_type', 'forward_value', 'forward_name', 'sip_h_X-ForwardType', 'sip_h_X-ForwardValue', 'sip_h_X-ForwardName', 'ai_agent_status']);
  for (const type of ['QUEUE', 'IVR', 'DEPARTMENT', 'GROUP', 'VOICEMAIL', 'VOICEMAILGROUP']) {
    const c = await runHelper(cutHelper(text), { type, value: 'x', fsServer: 'fs' });
    assert.ok(c.some(([, arg]) => arg === 'lead-uuid sip_h_X-Outbound'), type);
  }
});

test('patched: a transfer to an outside number or to AI keeps the flag', { skip }, async () => {
  const dir = copyApp();
  run(dir, '--apply');
  const text = fs.readFileSync(path.join(dir, 'lib', 'index.js'), 'utf8');
  for (const type of ['PHONE', 'NUMBER', 'AI', '']) {
    const c = await runHelper(cutHelper(text), { type, value: '+15551234567', fsServer: 'fs' });
    assert.ok(!c.some(([, arg]) => /sip_h_X-Outbound/.test(arg)), type || '(none)');
  }
});

test('apply twice, then revert twice: byte-identical to the build', { skip }, () => {
  const dir = copyApp();
  const lib = path.join(dir, 'lib', 'index.js');
  const before = fs.readFileSync(lib);
  const srcBefore = fs.existsSync(path.join(dir, 'src')) ? fs.readFileSync(path.join(dir, 'src', 'controllers', 'CallController.ts')) : null;
  run(dir, '--check');
  run(dir, '--apply');
  assert.match(run(dir, '--apply'), /already patched/);
  run(dir, '--revert');
  run(dir, '--revert');
  assert.ok(fs.readFileSync(lib).equals(before));
  if (srcBefore) assert.ok(fs.readFileSync(path.join(dir, 'src', 'controllers', 'CallController.ts')).equals(srcBefore));
});

test('a different build is refused and left alone', { skip }, () => {
  const dir = copyApp();
  const lib = path.join(dir, 'lib', 'index.js');
  fs.writeFileSync(lib, fs.readFileSync(lib, 'utf8').replace('await t("ai_agent_status","Transferred")}', 'await t("ai_agent_status","Moved")}'));
  const before = fs.readFileSync(lib);
  assert.throws(() => run(dir, '--apply'), /STOPPING|Command failed/);
  assert.ok(fs.readFileSync(lib).equals(before));
});
