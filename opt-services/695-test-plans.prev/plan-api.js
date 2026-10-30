#!/usr/bin/env node
/*
 * 695 shared test plans: results API. MCM_TEST_PLANS_V1, 22 Oct 2026.
 *
 * Saves what testers do on a test-plan page (results, notes, files, links, added cases,
 * uploaded plans) on 695's own server, so the page works for anyone with the link, no sign-in.
 * Dependency-free Node (>= 18). One process; every state change is a read-modify-write of
 * <data>/<plan>/state.json written atomically (temp file + rename), so no write is lost.
 *
 * Served behind nginx at https://695.mycountrymobile.com/test-plans-api/ (prefix stripped).
 *
 *   GET  /health
 *   GET  /state?plan=X&rev=N            204 when rev is unchanged, else the state testers see
 *   GET  /state?plan=X&all=1            the whole stored state: every result version (history) and removal mark
 *   POST /result       {plan,id,status?,note?,by}         status: new|pass|fail|block
 *   POST /file?plan&caseId&name&by      raw body, Content-Type = the file's type, <= 150 MB
 *   GET  /file/<id>.<ext>[?dl=1]        Range supported; only image/video/audio/pdf/text inline
 *   POST /file-delete  {plan,id}
 *   POST /link         {plan,caseId,url,name,by}
 *   POST /custom       {plan,section,title,where,link,role,steps[],expected,by}
 *   POST /custom-delete {plan,id}
 *   POST /plan         {plan,section,title,note,url?|fileId?,by}   (alias /plan-upload)
 *   POST /plan-delete  {plan,id}
 *
 * MCM_TEST_PLANS_GUARDS_V1 (batch 2, 29 Oct 2026; owner: testers' data is never changed, lost or hidden):
 *   - Result history: a re-save never overwrites. results[id] is the latest (what the page shows); history[id] keeps
 *     every version ever saved, oldest first, the latest included. Results saved before this version are moved into
 *     history the first time they are re-saved, byte-for-byte as they were. Covers every record kind the page writes:
 *     case results, DEV: developer notes, FIN: final checks, DONE: ticks, NOTE- free notes.
 *   - No hard deletes: /file-delete, /custom-delete and /plan-delete only add a mark in removed.{files,custom,plans}.
 *     The record and the file bytes stay; the page no longer lists a marked item (GET /state leaves it out) and
 *     /file/<id> answers 404 for it unless ?removed=1. Nothing in this file ever deletes a stored file.
 *   - GET /health names the build (build.json next to this file, written by deploy.sh), so a release can prove the
 *     running process is the new code.
 *
 * Settings (env): TP_HOST 127.0.0.1, TP_PORT 4791, TP_DATA /var/lib/695-test-plans,
 * TP_LOGS /var/log/695-test-plans, TP_MAX_FILE 157286400, TP_MAX_TOTAL 5368709120,
 * TP_RATE_N 30, TP_RATE_WIN_MS 10000.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MARK = 'MCM_TEST_PLANS_V1';
const GUARDS = 'MCM_TEST_PLANS_GUARDS_V1';
let BUILD = '';
try { BUILD = String(JSON.parse(fs.readFileSync(path.join(__dirname, 'build.json'), 'utf8')).build || ''); } catch (e) {}
const MB = 1024 * 1024;
const CFG = {
  host: process.env.TP_HOST || '127.0.0.1',
  port: Number(process.env.TP_PORT) || 4791,
  data: process.env.TP_DATA || '/var/lib/695-test-plans',
  logs: process.env.TP_LOGS || '/var/log/695-test-plans',
  maxFile: Number(process.env.TP_MAX_FILE) || 150 * MB,
  maxTotal: Number(process.env.TP_MAX_TOTAL) || 5 * 1024 * MB,
  maxJson: 256 * 1024,
  rateN: Number(process.env.TP_RATE_N) || 30,
  rateWin: Number(process.env.TP_RATE_WIN_MS) || 10000,
  maxPlans: 100,          // plan folders
  maxFilesPerPlan: 5000,  // files + links
  maxCustom: 2000,
  maxPlanDocs: 500,
  logDays: 60,
};

const PLAN_RE = /^[a-z0-9-]{1,40}$/;
const CASE_RE = /^[A-Za-z0-9_.:@+~-]{1,120}$/;
const FID_RE = /^[a-f0-9]{16}$/;
const CUSTOM_RE = /^T-[A-F0-9]{6}$/;
const EXT_RE = /^[a-z0-9]{1,8}$/;
const STATUSES = new Set(['new', 'pass', 'fail', 'block']);

/* ---------- small helpers ---------- */
const now = () => new Date().toISOString();
const hex = n => crypto.randomBytes(n).toString('hex');
class Bad extends Error { constructor(code, msg) { super(msg); this.code = code; } }
function str(v, max, { line = false, required = false, name = 'value' } = {}) {
  if (v == null || v === '') { if (required) throw new Bad(400, name + ' is required'); return ''; }
  if (typeof v !== 'string') throw new Bad(400, name + ' must be text');
  // drop control characters (keep tab and newline unless single-line)
  let s = v.replace(line ? /[\u0000-\u001f\u007f]/g : /[\u0000-\u0008\u000b-\u001f\u007f]/g, line ? ' ' : '');
  s = s.trim();
  if (required && !s) throw new Bad(400, name + ' is required');
  return s.slice(0, max);
}
const by = v => str(v, 40, { line: true, name: 'by' });
function needPlan(p) { if (typeof p !== 'string' || !PLAN_RE.test(p)) throw new Bad(400, 'plan must match ^[a-z0-9-]{1,40}$'); return p; }
function needCase(c) { if (typeof c !== 'string' || !CASE_RE.test(c)) throw new Bad(400, 'caseId is not valid'); return c; }
function needFid(i) { if (typeof i !== 'string' || !FID_RE.test(i)) throw new Bad(400, 'id is not valid'); return i; }
function httpUrl(u) {
  const s = str(u, 800, { line: true, required: true, name: 'url' });
  let x; try { x = new URL(s); } catch (e) { throw new Bad(400, 'url is not a valid link'); }
  if (x.protocol !== 'http:' && x.protocol !== 'https:') throw new Bad(400, 'url must start with http:// or https://');
  return s;
}
function fileName(n) {
  let s = str(n, 400, { line: true, name: 'name' }).replace(/[\\/]/g, '_').replace(/^\.+/, '');
  if (!s) s = 'file';
  return s.length > 200 ? s.slice(0, 120) + '…' + s.slice(-60) : s;
}
function extOf(name) { const m = /\.([A-Za-z0-9]{1,8})$/.exec(name); const e = m ? m[1].toLowerCase() : ''; return EXT_RE.test(e) ? e : 'bin'; }
const EXT_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', heic: 'image/heic', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', amr: 'audio/amr',
  pdf: 'application/pdf', txt: 'text/plain', log: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown', json: 'application/json', har: 'application/json',
  html: 'text/html', htm: 'text/html', xml: 'application/xml',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', doc: 'application/msword', xls: 'application/vnd.ms-excel', zip: 'application/zip',
};
function typeOf(header, ext) {
  let t = String(header || '').split(';')[0].trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9.+-]{0,40}\/[a-z0-9][a-z0-9.+-]{0,80}$/.test(t)) t = '';
  if (!t || t === 'application/octet-stream' || t === 'binary/octet-stream') t = EXT_TYPES[ext] || 'application/octet-stream';
  return t;
}
/* What a stored file is served as. Only these are ever shown in the browser; everything else
   (html, svg, xml, office files, zip, unknown) is a download with Content-Type octet-stream. */
const INLINE = /^(image\/(png|jpeg|gif|webp|avif|bmp)|video\/(mp4|webm|ogg|quicktime)|audio\/(mpeg|mp3|wav|x-wav|wave|ogg|mp4|x-m4a|aac|webm|flac|x-flac)|application\/pdf)$/;
const AS_TEXT = /^(text\/(plain|csv|markdown|x-log|tab-separated-values)|application\/json)$/;
function serveAs(type) {
  if (INLINE.test(type)) return { type, inline: true };
  if (AS_TEXT.test(type)) return { type: 'text/plain; charset=utf-8', inline: true };
  return { type: 'application/octet-stream', inline: false };
}

/* ---------- request log: one line per request, no bodies ---------- */
try { fs.mkdirSync(CFG.logs, { recursive: true }); } catch (e) {}
function logLine(line) {
  const f = path.join(CFG.logs, 'requests-' + now().slice(0, 10) + '.log');
  try { fs.appendFileSync(f, line + '\n'); } catch (e) { /* never fail a request over the log */ }
}
function pruneLogs() {
  try {
    const cut = Date.now() - CFG.logDays * 864e5;
    for (const f of fs.readdirSync(CFG.logs)) {
      const m = /^requests-(\d{4}-\d{2}-\d{2})\.log$/.exec(f);
      if (m && Date.parse(m[1]) < cut) fs.rmSync(path.join(CFG.logs, f), { force: true });
    }
  } catch (e) {}
}

/* ---------- state ---------- */
fs.mkdirSync(CFG.data, { recursive: true });
const empty = () => ({ rev: 0, results: {}, files: {}, custom: {}, plans: {} });
const planDir = p => path.join(CFG.data, p);
const stateFile = p => path.join(planDir(p), 'state.json');
const filesDir = p => path.join(planDir(p), 'files');
const cache = new Map(); // plan -> { mtimeMs, size, state }
function load(plan) {
  const f = stateFile(plan);
  let st; try { st = fs.statSync(f); } catch (e) { cache.delete(plan); return empty(); }
  const c = cache.get(plan);
  if (c && c.mtimeMs === st.mtimeMs && c.size === st.size) return c.state;
  const s = Object.assign(empty(), JSON.parse(fs.readFileSync(f, 'utf8')));
  cache.set(plan, { mtimeMs: st.mtimeMs, size: st.size, state: s });
  return s;
}
function planCount() { try { return fs.readdirSync(CFG.data, { withFileTypes: true }).filter(d => d.isDirectory() && PLAN_RE.test(d.name)).length; } catch (e) { return 0; } }
function ensurePlan(plan) {
  if (fs.existsSync(planDir(plan))) return;
  if (planCount() >= CFG.maxPlans) throw new Bad(507, 'too many test plans on this server');
  fs.mkdirSync(filesDir(plan), { recursive: true });
}
function save(plan, s) {
  ensurePlan(plan);
  s.rev = (Number(s.rev) || 0) + 1;
  const f = stateFile(plan), tmp = f + '.' + hex(4) + '.tmp';
  const fd = fs.openSync(tmp, 'wx', 0o640);
  try { fs.writeSync(fd, JSON.stringify(s)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (fs.existsSync(f)) { try { fs.copyFileSync(f, f.replace(/\.json$/, '.prev.json')); } catch (e) {} }
  fs.renameSync(tmp, f);
  const st = fs.statSync(f);
  cache.set(plan, { mtimeMs: st.mtimeMs, size: st.size, state: s });
  return s;
}
/* All writes go through here: clone, change, save. Single-threaded, synchronous: no races. */
function mutate(plan, fn) {
  const s = JSON.parse(JSON.stringify(load(plan)));
  const out = fn(s);
  if (out === false) return { s, changed: false };
  save(plan, s);
  return { s, changed: true, out };
}

/* ---------- storage use and the file index ---------- */
let used = 0, usedAt = 0;
const index = new Map(); // file id -> plan
function rescan() {
  let total = 0; index.clear();
  let plans = []; try { plans = fs.readdirSync(CFG.data).filter(n => PLAN_RE.test(n)); } catch (e) {}
  for (const p of plans) {
    const d = filesDir(p);
    try { for (const f of fs.readdirSync(d)) {
      const fp = path.join(d, f);
      // an unfinished upload: removed only when stale (6 h), never one still being written (the scan runs every 10 min)
      if (/\.(part)$/.test(f)) { try { if (Date.now() - fs.statSync(fp).mtimeMs > 6 * 3600e3) fs.rmSync(fp, { force: true }); } catch (e) {} continue; }
      try { total += fs.statSync(fp).size; } catch (e) {}
    } } catch (e) {}
    try { const s = load(p); for (const id of Object.keys(s.files || {})) index.set(id, p); } catch (e) {}
  }
  used = total; usedAt = Date.now();
}
function usage() { if (Date.now() - usedAt > 10 * 60e3) rescan(); return used; }
let lastMissScan = 0;
function planOfFile(id) {
  if (!index.has(id) && Date.now() - lastMissScan > 2000) { lastMissScan = Date.now(); rescanIndexOnly(); }
  return index.get(id);
}
function rescanIndexOnly() {
  index.clear();
  let plans = []; try { plans = fs.readdirSync(CFG.data).filter(n => PLAN_RE.test(n)); } catch (e) {}
  for (const p of plans) { try { for (const id of Object.keys(load(p).files || {})) index.set(id, p); } catch (e) {} }
}
/* No stored file is ever deleted (batch 2): a removal is a mark, see markRemoved. */
function marks(s) {
  if (!s.removed || typeof s.removed !== 'object') s.removed = {};
  for (const k of ['files', 'custom', 'plans']) if (!s.removed[k] || typeof s.removed[k] !== 'object') s.removed[k] = {};
  return s.removed;
}
const isRemoved = (s, kind, id) => !!(s.removed && s.removed[kind] && s.removed[kind][id]);
function markRemoved(s, kind, id, who) {
  const m = marks(s);
  if (m[kind][id]) return false;
  m[kind][id] = { by: who, at: now() };
  return true;
}
/* What testers see: the stored state without marked items, history or marks. ?all=1 gives everything stored. */
function view(s) {
  const out = { rev: s.rev, results: s.results, files: {}, custom: {}, plans: {} };
  for (const k of ['files', 'custom', 'plans']) for (const [id, v] of Object.entries(s[k] || {})) if (!isRemoved(s, k, id)) out[k][id] = v;
  for (const [k, v] of Object.entries(s)) if (!(k in out) && k !== 'history' && k !== 'removed') out[k] = v;
  return out;
}
const sameVersion = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------- rate limit on writes, per client address ---------- */
const hits = new Map();
function clientIp(req) {
  // Only nginx on the same machine can reach us (we listen on 127.0.0.1); it sets X-Real-IP
  // from the Cloudflare-verified visitor address.
  const xr = req.headers['x-real-ip'];
  if (xr) return String(xr).slice(0, 64);
  const xf = req.headers['x-forwarded-for'];
  if (xf) return String(xf).split(',')[0].trim().slice(0, 64);
  return req.socket.remoteAddress || '?';
}
function limited(ip) {
  const t = Date.now(), win = t - CFG.rateWin;
  const a = (hits.get(ip) || []).filter(x => x > win);
  if (a.length >= CFG.rateN) { hits.set(ip, a); return true; }
  a.push(t); hits.set(ip, a); return false;
}
setInterval(() => { const win = Date.now() - CFG.rateWin; for (const [k, a] of hits) { const b = a.filter(x => x > win); if (b.length) hits.set(k, b); else hits.delete(k); } }, 30e3).unref();

/* ---------- responses ---------- */
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' };
function send(res, code, obj, extra) {
  if (res.headersSent) return;
  const body = obj == null ? '' : JSON.stringify(obj);
  res.writeHead(code, Object.assign({}, BASE_HEADERS, { 'Cache-Control': 'no-store' },
    obj == null ? {} : { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) }, extra || {}));
  res.end(body);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > CFG.maxJson) return reject(new Bad(413, 'request is over 256 KB'));
    const chunks = []; let n = 0, over = false;
    req.on('data', c => { if (over) return; n += c.length; if (n > CFG.maxJson) { over = true; reject(new Bad(413, 'request is over 256 KB')); } else chunks.push(c); });
    req.on('end', () => {
      if (over) return;
      let v; try { v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return reject(new Bad(400, 'body is not JSON')); }
      if (!v || typeof v !== 'object' || Array.isArray(v)) return reject(new Bad(400, 'body must be a JSON object'));
      resolve(v);
    });
    req.on('error', reject);
  });
}

/* ---------- handlers ---------- */
async function postResult(b) {
  const plan = needPlan(b.plan), id = needCase(b.id);
  const hasStatus = b.status !== undefined && b.status !== null, hasNote = b.note !== undefined && b.note !== null;
  if (!hasStatus && !hasNote) throw new Bad(400, 'send a status or a note');
  if (hasStatus && !STATUSES.has(b.status)) throw new Bad(400, 'status must be new, pass, fail or block');
  const note = hasNote ? str(b.note, 4000, { name: 'note' }) : undefined;
  const who = by(b.by);
  const { s } = mutate(plan, s => {
    const cur = s.results[id] || {};
    const next = { status: hasStatus ? b.status : (cur.status || 'new'), note: hasNote ? note : (cur.note || ''), by: who, at: now() };
    if (!s.history || typeof s.history !== 'object') s.history = {};
    const h = Array.isArray(s.history[id]) ? s.history[id] : (s.history[id] = []);
    // the version on file now goes into history first (exact object, untouched), unless it is already the last one there
    if (s.results[id] && !(h.length && sameVersion(h[h.length - 1], s.results[id]))) h.push(s.results[id]);
    h.push(next);
    s.results[id] = next;
  });
  return { ok: true, rev: s.rev, result: s.results[id] };
}
async function postLink(b) {
  const plan = needPlan(b.plan), caseId = needCase(b.caseId), url = httpUrl(b.url);
  const name = str(b.name, 120, { line: true }) || url.slice(0, 120);
  const id = hex(8);
  const { s } = mutate(plan, s => {
    if (Object.keys(s.files).length >= CFG.maxFilesPerPlan) throw new Bad(507, 'this plan has too many files and links');
    s.files[id] = { caseId, name, kind: 'link', url, by: by(b.by), at: now() };
  });
  index.set(id, plan);
  return { ok: true, rev: s.rev, id, file: s.files[id] };
}
async function postFileDelete(b) {
  const plan = needPlan(b.plan), id = needFid(b.id), who = by(b.by);
  const r = mutate(plan, s => {
    if (!s.files[id] || isRemoved(s, 'files', id)) return false;
    markRemoved(s, 'files', id, who);
    for (const [pid, p] of Object.entries(s.plans)) if (p.fileId === id) markRemoved(s, 'plans', pid, who);
  });
  return { ok: true, rev: r.s.rev, removed: r.changed };
}
async function postCustom(b) {
  const plan = needPlan(b.plan);
  const section = str(b.section, 200, { line: true, required: true, name: 'section' });
  const title = str(b.title, 160, { line: true, required: true, name: 'title' });
  if (b.steps != null && !Array.isArray(b.steps)) throw new Bad(400, 'steps must be a list');
  const steps = (b.steps || []).filter(x => typeof x === 'string').map(x => str(x, 600, { line: true })).filter(Boolean).slice(0, 30);
  if (!steps.length) throw new Bad(400, 'steps are required');
  const expected = str(b.expected, 1200, { required: true, name: 'expected' });
  const doc = { section, title, where: str(b.where, 160, { line: true }), link: str(b.link, 300, { line: true }), role: str(b.role, 40, { line: true }), steps, expected, by: by(b.by), at: now() };
  let id;
  const { s } = mutate(plan, s => {
    if (Object.keys(s.custom).length >= CFG.maxCustom) throw new Bad(507, 'this plan has too many added cases');
    do { id = 'T-' + hex(3).toUpperCase(); } while (s.custom[id]);
    s.custom[id] = doc;
  });
  return { ok: true, rev: s.rev, id, custom: s.custom[id] };
}
async function postCustomDelete(b) {
  const plan = needPlan(b.plan);
  if (typeof b.id !== 'string' || !CUSTOM_RE.test(b.id)) throw new Bad(400, 'id is not valid');
  const who = by(b.by);
  const r = mutate(plan, s => { if (!s.custom[b.id] || isRemoved(s, 'custom', b.id)) return false; markRemoved(s, 'custom', b.id, who); });
  return { ok: true, rev: r.s.rev, removed: r.changed };
}
async function postPlan(b) {
  const plan = needPlan(b.plan);
  const section = str(b.section, 200, { line: true, required: true, name: 'section' });
  const title = str(b.title, 140, { line: true, required: true, name: 'title' });
  const note = str(b.note, 400, { name: 'note' });
  const hasUrl = b.url != null && b.url !== '', hasFile = b.fileId != null && b.fileId !== '';
  if (!hasUrl && !hasFile) throw new Bad(400, 'send a url or a fileId');
  const url = hasUrl ? httpUrl(b.url) : undefined;
  const fileId = hasFile ? needFid(b.fileId) : undefined;
  const id = hex(8);
  const { s } = mutate(plan, s => {
    if (Object.keys(s.plans).length >= CFG.maxPlanDocs) throw new Bad(507, 'this plan has too many uploaded test plans');
    const doc = { section, title, note, by: by(b.by), at: now() };
    if (url) doc.url = url;
    if (fileId) {
      const f = s.files[fileId];
      if (!f || f.kind !== 'file' || isRemoved(s, 'files', fileId)) throw new Bad(400, 'fileId is not an uploaded file of this plan');
      Object.assign(doc, { fileId, name: f.name, type: f.type, size: f.size, ext: f.ext });
    }
    s.plans[id] = doc;
  });
  return { ok: true, rev: s.rev, id, plan: s.plans[id] };
}
async function postPlanDelete(b) {
  const plan = needPlan(b.plan), id = needFid(b.id), who = by(b.by);
  const r = mutate(plan, s => {
    const p = s.plans[id]; if (!p || isRemoved(s, 'plans', id)) return false;
    markRemoved(s, 'plans', id, who);
    if (p.fileId && s.files[p.fileId]) markRemoved(s, 'files', p.fileId, who);
  });
  return { ok: true, rev: r.s.rev, removed: r.changed };
}

function postFile(req, res, q) {
  const plan = needPlan(q.get('plan')), caseId = needCase(q.get('caseId'));
  const name = fileName(q.get('name')), who = by(q.get('by'));
  const ext = extOf(name), type = typeOf(req.headers['content-type'], ext);
  const declared = req.headers['content-length'] != null ? Number(req.headers['content-length']) : null;
  if (declared != null && declared > CFG.maxFile) throw new Bad(413, 'the file is over ' + Math.round(CFG.maxFile / MB) + ' MB');
  if (usage() + (declared || 0) > CFG.maxTotal) throw new Bad(507, 'the test-plan storage is full');
  {
    const s0 = load(plan);
    if (Object.keys(s0.files).length >= CFG.maxFilesPerPlan) throw new Bad(507, 'this plan has too many files and links');
  }
  ensurePlan(plan);
  fs.mkdirSync(filesDir(plan), { recursive: true });
  const id = hex(8), final = path.join(filesDir(plan), id + '.' + ext), part = final + '.part';
  return new Promise(resolve => {
    let n = 0, done = false;
    const ws = fs.createWriteStream(part, { flags: 'wx', mode: 0o640 });
    const stop = (code, msg) => {
      if (done) return; done = true;
      req.unpipe(ws); ws.once('close', () => fs.rm(part, { force: true }, () => {})); ws.destroy(); fs.rm(part, { force: true }, () => {});
      res.on('finish', () => req.destroy());
      send(res, code, { error: msg }, { Connection: 'close' });
      resolve();
    };
    req.on('data', c => {
      n += c.length;
      if (n > CFG.maxFile) stop(413, 'the file is over ' + Math.round(CFG.maxFile / MB) + ' MB');
      else if (used + n > CFG.maxTotal) stop(507, 'the test-plan storage is full');
    });
    req.on('aborted', () => stop(400, 'upload was interrupted'));
    req.on('error', () => stop(400, 'upload was interrupted'));
    ws.on('error', () => stop(500, 'could not store the file'));
    ws.on('finish', () => {
      if (done) return;
      if (!n) return stop(400, 'the file is empty');
      if (declared != null && n !== declared) return stop(400, 'upload was interrupted');
      try {
        fs.renameSync(part, final);
        const { s } = mutate(plan, s => { s.files[id] = { caseId, name, type, size: n, ext, kind: 'file', by: who, at: now() }; });
        used += n; index.set(id, plan); done = true;
        send(res, 200, { ok: true, rev: s.rev, id, file: s.files[id], url: 'file/' + id + '.' + ext });
      } catch (e) {
        fs.rm(part, { force: true }, () => {}); fs.rm(final, { force: true }, () => {});
        done = false; stop(e instanceof Bad ? e.code : 500, e instanceof Bad ? e.message : 'could not store the file');
      }
      resolve();
    });
    req.pipe(ws);
  });
}

function getFile(req, res, name, q) {
  const m = /^([a-f0-9]{16})\.([a-z0-9]{1,8})$/.exec(name);
  if (!m) return send(res, 404, { error: 'not found' });
  const [, id, ext] = m;
  const qp = q.get('plan');
  const plan = qp && PLAN_RE.test(qp) ? qp : planOfFile(id);
  if (!plan) return send(res, 404, { error: 'not found' });
  const st0 = load(plan), f = st0.files[id];
  if (!f || f.kind !== 'file' || f.ext !== ext) return send(res, 404, { error: 'not found' });
  if (isRemoved(st0, 'files', id) && q.get('removed') !== '1') return send(res, 404, { error: 'not found' });
  const fp = path.join(filesDir(plan), id + '.' + ext);
  let st; try { st = fs.statSync(fp); } catch (e) { return send(res, 404, { error: 'not found' }); }
  const as = serveAs(f.type || '');
  const dl = q.get('dl') === '1' || !as.inline;
  const ascii = f.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const h = Object.assign({}, BASE_HEADERS, {
    'Content-Type': as.type,
    'Content-Disposition': (dl ? 'attachment' : 'inline') + '; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(f.name),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
    'ETag': '"' + id + '-' + st.size + '"',
    'Last-Modified': st.mtime.toUTCString(),
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  // Nothing stored here may run script on 695's origin. PDFs keep the browser's viewer working
  // (a sandbox CSP stops Chrome's viewer); everything else is sandboxed.
  if (as.type !== 'application/pdf') h['Content-Security-Policy'] = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'";
  if (req.headers['if-none-match'] === h.ETag) { res.writeHead(304, h); return res.end(); }
  let start = 0, end = st.size - 1, code = 200;
  const range = req.headers.range;
  if (range && st.size > 0) {
    const r = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (r && (r[1] !== '' || r[2] !== '')) {
      if (r[1] === '') { const k = Number(r[2]); start = Math.max(0, st.size - k); }
      else { start = Number(r[1]); if (r[2] !== '') end = Math.min(Number(r[2]), st.size - 1); }
      if (start > end || start >= st.size || (r[1] === '' && Number(r[2]) === 0)) {
        res.writeHead(416, Object.assign(h, { 'Content-Range': 'bytes */' + st.size, 'Content-Length': 0 })); return res.end();
      }
      code = 206; h['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
    } // several ranges or a malformed header: send the whole file (allowed by RFC 9110)
  }
  h['Content-Length'] = st.size ? end - start + 1 : 0;
  res.writeHead(code, h);
  if (req.method === 'HEAD' || !st.size) return res.end();
  const rs = fs.createReadStream(fp, { start, end });
  rs.on('error', () => res.destroy());
  rs.pipe(res);
}

const POSTS = {
  '/result': postResult, '/file-delete': postFileDelete, '/link': postLink,
  '/custom': postCustom, '/custom-delete': postCustomDelete,
  '/plan': postPlan, '/plan-upload': postPlan, '/plan-delete': postPlanDelete,
};

async function handle(req, res) {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname.replace(/\/{2,}/g, '/');
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (p === '/health' || p === '/') return send(res, 200, { ok: true, service: 'test-plans-api', version: MARK, guards: GUARDS, build: BUILD });
    if (p === '/state') {
      const plan = needPlan(u.searchParams.get('plan'));
      const s = load(plan);
      const rev = u.searchParams.get('rev');
      if (rev != null && rev !== '' && Number(rev) === s.rev) return send(res, 204, null);
      return send(res, 200, u.searchParams.get('all') === '1' ? s : view(s));
    }
    if (p.startsWith('/file/')) return getFile(req, res, p.slice(6), u.searchParams);
    return send(res, 404, { error: 'not found' });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' }, { Allow: 'GET, HEAD, POST' });
  if (p !== '/file' && !POSTS[p]) return send(res, 404, { error: 'not found' });
  if (limited(clientIp(req))) {
    res.on('finish', () => { if (!req.complete) req.destroy(); });
    return send(res, 429, { error: 'too many changes at once, wait a few seconds' }, { 'Retry-After': '10' });
  }
  if (p === '/file') return postFile(req, res, u.searchParams);
  const body = await readJson(req);
  return send(res, 200, await POSTS[p](body));
}

const server = http.createServer((req, res) => {
  const t0 = process.hrtime.bigint();
  res.on('close', () => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const pth = String(req.url || '').slice(0, 300).replace(/\s/g, '%20');
    logLine(now() + ' ' + req.method + ' ' + pth + ' ' + res.statusCode + ' ' + ms.toFixed(1) + 'ms' + (res.writableFinished ? '' : ' aborted'));
  });
  handle(req, res).catch(e => {
    if (e instanceof Bad) {
      if (e.code === 413) res.on('finish', () => { if (!req.complete) req.destroy(); });
      return send(res, e.code, { error: e.message }, e.code === 413 ? { Connection: 'close' } : undefined);
    }
    console.error(now(), 'error', req.method, req.url, e && e.stack || e);
    send(res, 500, { error: 'server error' });
  });
});
server.requestTimeout = 0;           // big uploads on slow links
server.headersTimeout = 30e3;
server.keepAliveTimeout = 5e3;

if (require.main === module) {
  rescan(); pruneLogs();
  setInterval(pruneLogs, 6 * 3600e3).unref();
  server.listen(CFG.port, CFG.host, () => console.log(now(), MARK, 'listening on', CFG.host + ':' + CFG.port, 'data', CFG.data, 'logs', CFG.logs));
  const bye = () => server.close(() => process.exit(0));
  process.on('SIGTERM', bye); process.on('SIGINT', bye);
}
module.exports = { server, CFG, serveAs, view };
