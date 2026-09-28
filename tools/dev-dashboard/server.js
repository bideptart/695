// Developer dashboard API: serves state, runs the git collector, accepts auditor updates from the CLI only (localhost).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { collect } = require('./collect');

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
    if (req.method === 'GET' && p === '/health') return send(res, 200, { ok: true, rev: state.rev });
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 500, { error: 'server error' });
    console.error(e);
  }
}).listen(PORT, '127.0.0.1', () => console.log('devdash-api on 127.0.0.1:' + PORT));

setInterval(() => { runSync().catch(e => console.error('sync', e.message)); }, 30 * 60 * 1000);
setTimeout(() => { runSync().catch(e => console.error('sync', e.message)); }, 5000);
