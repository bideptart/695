// Developer dashboard API: serves state, runs the git collector, accepts auditor updates from the CLI only (localhost).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { collect } = require('./collect');
const { execFile } = require('child_process');

const PORT = Number(process.env.PORT || 8973);
const DATA = process.env.DEVDASH_DATA || '/var/lib/mcm-devdash';
const STATE = path.join(DATA, 'state.json');
const SEED = path.join(__dirname, 'seed.json');
const SYNC_MIN_MS = 60 * 1000;

fs.mkdirSync(DATA, { recursive: true });

function initState() {
  const seed = JSON.parse(fs.readFileSync(SEED, 'utf8'));
  const now = new Date().toISOString();
  const items = {};
  const auditAt = seed.audit.date + 'T21:00:00.000Z';
  for (const it of seed.items) items[it.id] = Object.assign({}, it, { history: [{ at: auditAt, status: it.status, by: 'audit ' + seed.audit.date, note: it.note }] });
  return { rev: 1, audits: [seed.audit], items, commits: [], events: [{ at: now, type: 'seed', text: 'Dashboard created from the ' + seed.audit.date + ' audit' }], lastSync: null, syncErrors: [] };
}
let state;
let stateMtime = 0;
try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { state = initState(); save(); }
function reloadIfChanged() {
  try { const m = fs.statSync(STATE).mtimeMs; if (m > stateMtime) { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); stateMtime = m; } } catch (e) {}
}
function save() {
  state.rev = (state.rev || 0) + 1;
  fs.writeFileSync(STATE + '.tmp', JSON.stringify(state));
  fs.renameSync(STATE + '.tmp', STATE);
  stateMtime = fs.statSync(STATE).mtimeMs;
}

function repoNames() {
  try { return (JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8')).repos || []).map(r => r.name + (r.url ? ' (' + r.url.replace(/^https?:\/\/[^@/]*@/, 'https://') + ')' : ' (' + r.path + ')')); } catch (e) { return []; }
}

let checking = null, lastCheckAt = 0;
const CHECK_MIN_MS = 2 * 60 * 1000;
function runCheck(by) {
  if (checking) return checking;
  checking = new Promise((resolve) => {
    execFile('python3', [path.join(__dirname, 'livecheck.py')], { timeout: 240000, maxBuffer: 8 * 1024 * 1024 }, (e, out) => {
      lastCheckAt = Date.now();
      let data;
      try { data = JSON.parse(out); } catch (_) { data = { at: new Date().toISOString(), results: {}, error: 'check run failed' + (e ? ': ' + e.message.split('\n')[0] : '') }; }
      reloadIfChanged();
      const prev = (state.checks && state.checks.results) || {};
      for (const [id, r] of Object.entries(data.results || {})) {
        const p = prev[id];
        r.since = p && p.pass === r.pass ? p.since : data.at;
        if (p && p.pass !== r.pass && r.pass !== null) state.events.push({ at: data.at, type: 'check', id, text: 'Live check ' + id + (r.pass ? ' now PASSES: ' : ' now FAILS: ') + r.evidence });
      }
      const n = Object.values(data.results || {}), passN = n.filter(r => r.pass === true).length;
      state.checks = { at: data.at, by, error: data.error || '', results: data.results || {}, backups: data.backups || [] };
      state.checkRuns = (state.checkRuns || []).concat({ at: data.at, by, pass: passN, total: n.length }).slice(-500);
      save();
      resolve({ pass: passN, total: n.length, error: data.error });
    });
  }).finally(() => { checking = null; });
  return checking;
}

let syncing = null, lastSyncAt = 0;
async function runSync() {
  if (syncing) return syncing;
  syncing = (async () => {
    reloadIfChanged();
    const r = await collect(state, DATA);
    lastSyncAt = Date.now();
    if (r.changed) save(); else { state.lastSync = new Date().toISOString(); save(); }
    return r;
  })().finally(() => { syncing = null; });
  return syncing;
}

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(obj === null ? '' : JSON.stringify(obj));
}
function isLocal(req) { const a = req.socket.remoteAddress || ''; return (a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1') && !req.headers['x-real-ip']; }

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname.replace(/^\/+/, '/');
  try {
    if (req.method === 'GET' && p === '/state') {
      reloadIfChanged();
      const since = Number(url.searchParams.get('rev') || 0);
      if (since && since === state.rev) return send(res, 204, null);
      return send(res, 200, Object.assign({}, state, { repos: repoNames() }));
    }
    if (req.method === 'POST' && p === '/sync') {
      if (Date.now() - lastSyncAt < SYNC_MIN_MS && !isLocal(req)) return send(res, 429, { error: 'Synced less than a minute ago' });
      const r = await runSync();
      return send(res, 200, { ok: true, newCommits: r.newCommits, claimed: r.claimed, rev: state.rev });
    }
    if (req.method === 'POST' && p === '/check') {
      if (Date.now() - lastCheckAt < CHECK_MIN_MS && !isLocal(req)) return send(res, 429, { error: 'Checked less than 2 minutes ago' });
      const r = await runCheck(isLocal(req) ? 'schedule/cli' : 'dashboard button');
      return send(res, 200, Object.assign({ ok: true, rev: state.rev }, r));
    }
    if (req.method === 'GET' && p === '/health') return send(res, 200, { ok: true, rev: state.rev });
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 500, { error: 'server error' });
    console.error(e);
  }
}).listen(PORT, '127.0.0.1', () => console.log('devdash-api on 127.0.0.1:' + PORT));

setInterval(() => { runSync().catch(e => console.error('sync', e.message)); }, 30 * 60 * 1000);
setInterval(() => { runCheck('every 3 hours').catch(e => console.error('check', e.message)); }, 3 * 60 * 60 * 1000);
setTimeout(() => { runCheck('service start').catch(() => {}); }, 15000);
setTimeout(() => { runSync().catch(e => console.error('sync', e.message)); }, 5000);
