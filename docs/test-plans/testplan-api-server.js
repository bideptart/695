// Shared results for the test-plan pages: status, notes and pictures, one file per plan.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8971;
const DATA = '/var/lib/mcm-testplans';
const IMG = path.join(DATA, 'img');
const MAX_BODY = 8 * 1024 * 1024;
const PLAN_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const ID_RE = /^[A-Za-z0-9._-]{1,60}$/;

fs.mkdirSync(IMG, { recursive: true });

const cache = new Map();
function load(plan) {
  if (cache.has(plan)) return cache.get(plan);
  const f = path.join(DATA, plan + '.json');
  let v = { rev: 0, results: {}, shots: {} };
  try { v = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  cache.set(plan, v);
  return v;
}
let saving = Promise.resolve();
function save(plan) {
  const v = load(plan);
  v.rev++;
  const f = path.join(DATA, plan + '.json');
  const body = JSON.stringify(v);
  saving = saving.then(() => fs.promises.writeFile(f + '.tmp', body).then(() => fs.promises.rename(f + '.tmp', f))).catch(() => {});
  return v.rev;
}

function send(res, code, obj, headers) {
  const body = obj === null ? '' : JSON.stringify(obj);
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
  }, headers || {}));
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const parts = [];
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { reject(new Error('too big')); req.destroy(); return; } parts.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const clean = (s, n) => String(s == null ? '' : s).slice(0, n);
function writeImage(id, suffix, dataUrl, limit) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) return false;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > limit) return false;
  fs.writeFileSync(path.join(IMG, id + suffix), buf);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const route = url.pathname.replace(/\/+$/, '') || '/';
  if (req.method === 'OPTIONS') return send(res, 204, null);
  if (route === '/health') return send(res, 200, { ok: true, plans: fs.readdirSync(DATA).filter(f => f.endsWith('.json')).length });

  if (route === '/state' && req.method === 'GET') {
    const plan = url.searchParams.get('plan') || '';
    if (!PLAN_RE.test(plan)) return send(res, 400, { error: 'bad plan' });
    const v = load(plan);
    const since = Number(url.searchParams.get('rev') || -1);
    if (since === v.rev) return send(res, 204, null);
    return send(res, 200, { rev: v.rev, results: v.results, shots: v.shots });
  }

  if (route.startsWith('/img/') && req.method === 'GET') {
    const id = route.slice(5);
    if (!ID_RE.test(id)) return send(res, 400, { error: 'bad id' });
    const file = path.join(IMG, id + (url.searchParams.get('size') === 'thumb' ? '_t.jpg' : '.jpg'));
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, { error: 'no picture' });
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' });
      res.end(buf);
    });
    return;
  }

  if (req.method !== 'POST') return send(res, 404, { error: 'not found' });

  let b;
  try { b = await readBody(req); } catch (e) { return send(res, 413, { error: 'body too big or not json' }); }
  const plan = clean(b.plan, 40);
  if (!PLAN_RE.test(plan)) return send(res, 400, { error: 'bad plan' });
  const v = load(plan);

  if (route === '/result') {
    const id = clean(b.id, 60);
    if (!ID_RE.test(id)) return send(res, 400, { error: 'bad id' });
    const cur = v.results[id] || {};
    v.results[id] = {
      status: ['pass', 'fail', 'block', 'new'].includes(b.status) ? b.status : (cur.status || 'new'),
      note: b.note === undefined ? (cur.note || '') : clean(b.note, 4000),
      by: clean(b.by || cur.by || '', 40),
      at: new Date().toISOString()
    };
    return send(res, 200, { rev: save(plan), result: v.results[id] });
  }

  if (route === '/shot') {
    const caseId = clean(b.caseId, 60);
    if (!ID_RE.test(caseId)) return send(res, 400, { error: 'bad case' });
    if (Object.keys(v.shots).length >= 800) return send(res, 507, { error: 'too many pictures on this plan' });
    const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    if (!writeImage(id, '.jpg', b.full, 3 * 1024 * 1024)) return send(res, 400, { error: 'bad picture' });
    if (!writeImage(id, '_t.jpg', b.thumb, 300 * 1024)) { try { fs.unlinkSync(path.join(IMG, id + '.jpg')); } catch (e) {} return send(res, 400, { error: 'bad thumbnail' }); }
    v.shots[id] = { caseId, name: clean(b.name, 60), by: clean(b.by, 40), at: new Date().toISOString() };
    return send(res, 200, { rev: save(plan), id });
  }

  if (route === '/shot-delete') {
    const id = clean(b.id, 60);
    if (!ID_RE.test(id) || !v.shots[id]) return send(res, 404, { error: 'no picture' });
    delete v.shots[id];
    for (const s of ['.jpg', '_t.jpg']) { try { fs.unlinkSync(path.join(IMG, id + s)); } catch (e) {} }
    return send(res, 200, { rev: save(plan) });
  }

  return send(res, 404, { error: 'not found' });
});

server.listen(PORT, '127.0.0.1', () => console.log('testplan-api on 127.0.0.1:' + PORT));
