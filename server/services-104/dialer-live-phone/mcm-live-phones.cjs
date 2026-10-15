'use strict';
/*
 * MCM_DIALER_LIVE_PHONE_V1 (10 Oct 2026) - which agents have a phone that can
 * actually ring right now.
 *
 * campaign-api's dialer counts an agent as free (and opens one Progressive /
 * Predictive line for them) when their queue row says Available and their
 * browser session row says online. Both rows outlive the browser: on 9 Oct a
 * Progressive campaign started with six "free" agents and dialled six leads
 * at once, while only one or two phones were registered on the switch - the
 * calls were answered with nobody to take them and ended ABANDONED.
 *
 * This asks FreeSWITCH (`show registrations`, read-only, over its event
 * socket - the same command default-api's desk-phone list uses) and returns
 * the set of `<extension>@<domain>` that have a current registration: a desk
 * phone (`1000`) or the browser phone (`1000_web`). The answer is cached for
 * a few seconds so a dialer tick per campaign does not ask the switch each
 * time. When the switch cannot be asked it returns null, and the dialer then
 * behaves exactly as it did before this file existed.
 */
const net = require('net');

const CACHE_MS = 4000;
const TIMEOUT_MS = 1500;
const NL = String.fromCharCode(10);

let cached = { at: 0, value: null };
let pending = null;

function configured(env) {
  return Boolean(env.FS_ESL_HOST && env.FS_ESL_PORT && env.FS_ESL_PASSWORD);
}

/* `1000_web` -> `1000`; `1000` -> `1000`. The browser phone registers as the
   extension with a `_web` (or other `_word`) suffix. */
function baseUser(user) {
  const u = String(user || '').trim().toLowerCase();
  const m = /^(.+?)_[a-z][a-z0-9]*$/.exec(u);
  return m ? m[1] : u;
}

/* Parse the CSV `show registrations` prints. Rows whose absolute expiry has
   passed are dropped (the switch keeps printing them until its own cleanup);
   a row with no usable expiry is kept. Pure. */
function parse(body, nowMs) {
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  const out = new Set();
  for (const raw of String(body || '').split(NL)) {
    const line = raw.trim();
    if (!line || line.startsWith('reg_user,') || /^\d+ total\.?$/.test(line)) continue;
    const cells = line.split(',');
    if (cells.length < 5) continue;
    const user = cells[0];
    const realm = String(cells[1] || '').trim().toLowerCase();
    const expires = Number(cells[4]);
    if (!user || !realm) continue;
    if (Number.isFinite(expires) && expires > 0 && expires * 1000 <= now) continue;
    out.add(baseUser(user) + '@' + realm);
  }
  return out;
}

function eslApi(command, env) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: String(env.FS_ESL_HOST), port: Number(env.FS_ESL_PORT) });
    let buffer = '';
    let stage = 'auth';
    let done = false;
    const finish = (err, body) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(body || '');
    };
    const timer = setTimeout(() => finish(new Error('esl timeout')), TIMEOUT_MS);
    socket.on('error', (e) => finish(e));
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        const headerEnd = buffer.indexOf(NL + NL);
        if (headerEnd < 0) return;
        const header = buffer.slice(0, headerEnd);
        const lenMatch = /Content-Length:\s*(\d+)/i.exec(header);
        const len = lenMatch ? Number(lenMatch[1]) : 0;
        if (buffer.length < headerEnd + 2 + len) return;
        const body = buffer.slice(headerEnd + 2, headerEnd + 2 + len);
        buffer = buffer.slice(headerEnd + 2 + len);
        if (/Content-Type:\s*auth\/request/i.test(header)) {
          socket.write('auth ' + env.FS_ESL_PASSWORD + NL + NL);
        } else if (stage === 'auth' && /Content-Type:\s*command\/reply/i.test(header)) {
          if (!/Reply-Text:\s*\+OK/i.test(header)) return finish(new Error('esl auth refused'));
          stage = 'sent';
          socket.write('api ' + command + NL + NL);
        } else if (stage === 'sent' && /Content-Type:\s*api\/response/i.test(header)) {
          return finish(null, body);
        }
      }
    });
  });
}

/* The set of `<extension>@<domain>` with a live phone, or null when the
   switch could not be asked (no settings, refused, timed out). */
async function livePhones(env) {
  const e = env || process.env;
  if (!configured(e)) return null;
  const now = Date.now();
  if (cached.value && now - cached.at < CACHE_MS) return cached.value;
  if (!pending) {
    pending = eslApi('show registrations', e)
      .then((body) => {
        cached = { at: Date.now(), value: parse(body) };
        return cached.value;
      })
      .catch(() => null)
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

/* True / false for one agent row name (`9773@domain`); true when unknown, so
   a switch that cannot be asked never stops the dialer. */
function hasLivePhone(phones, agentName) {
  if (!phones) return true;
  const name = String(agentName || '').trim().toLowerCase();
  if (!name || name.indexOf('@') < 0) return true;
  const at = name.indexOf('@');
  return phones.has(baseUser(name.slice(0, at)) + '@' + name.slice(at + 1));
}

module.exports = { livePhones, hasLivePhone, parse, baseUser, _reset: () => { cached = { at: 0, value: null }; pending = null; } };
