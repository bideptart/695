"use strict";
/* MCM_LIVE_SNAPSHOT_V1 (24 Oct 2026) - esl-manager answers NATS
   "callcenter.live.snapshot" again: the calls in progress for ONE company.

   Who asks: socket-api SocketController.emitSwitchLiveCalls (after every
   "dash-live-calls" ask from a live board: People, person page, Monitoring,
   Calls & presence) publishes {domain} with a 4 s timeout and, when rows come
   back, emits "dash-live-calls-response" {source:"switch", verified}. The
   portal's live-call board (src/lib/live-call-board.ts) adds/merges those rows
   and lets only a VERIFIED switch snapshot remove rows.

   Why it was gone: the responder lived in lib/index.js only (10 Sep,
   CallController.liveSnapshot + NatsController subscription). The 11 Sep
   rebuild from src/ dropped it; since then every ask times out
   (socket-api-error.log: "NATS request to callcenter.live.snapshot failed:
   TIMEOUT") and a page opened after a call began never learns of that call.

   Rows (same contract as 10 Sep):
     tracked  every call esl-manager tracks (aLegMap -> the same payload the
              call events carry, __buildTrackedCallPayload), status
              on_hold | answered | connecting;
     bridge   every bridged pair in the store (bridgeCalls) not already listed,
              status answered.
   verified  true when the switch answered `show channels as json`; then a row
             is kept only when one of its legs (call_uuid, b_leg_uuid,
             other_leg_uuid) is a live channel. A switch that cannot be asked
             leaves the rows unverified (the board then never removes rows).
   Tenant:   a request without a domain is refused (status 400, no rows); a row
             is returned only when its own domain equals the request's.
   Cost:     one `show channels as json` per second at most, whatever the
             number of boards asking (CACHE_MS). Reads only - never sends a
             command that changes a call.

   This file is identical in lib/ (loaded by the patched bundle with
   require("./mcm-live-snapshot.cjs")) and src/controllers/ (bundled by
   webpack from NatsController.ts), so a rebuild from src keeps it. */

const MARK = "MCM_LIVE_SNAPSHOT_V1";
const SUBJECT = "callcenter.live.snapshot";
const CACHE_MS = 1000;
const MAX_ROWS = 500;
const SUMMARY_EVERY_MS = 60000;

const normalizeDomain = (v) =>
  String(v == null ? "" : v).trim().toLowerCase().split(";")[0].split(":")[0].trim();

const low = (v) => String(v == null ? "" : v).trim().toLowerCase();

/* `show channels as json` -> [{uuid, call_uuid, name, ...}], or null when the
   reply is not a channel list (empty, -ERR, not JSON): null = not verified. */
const parseShowChannels = (body) => {
  const text = String(body == null ? "" : body).trim();
  if (!text || text.indexOf("-ERR") === 0) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
  if (!Array.isArray(parsed.rows) && !("row_count" in parsed)) return null;
  return rows
    .filter((row) => row && typeof row === "object" && row.uuid)
    .map((row) => ({
      uuid: String(row.uuid || ""),
      call_uuid: String(row.call_uuid || ""),
      name: String(row.name || ""),
    }));
};

const snapshotStatus = (tracked) => {
  if (!tracked) return "connecting";
  if (tracked.on_hold) return "on_hold";
  return tracked.answered_time ? "answered" : "connecting";
};

const isYes = (v) => /^(y|yes|true|1)$/i.test(String(v == null ? "" : v).trim());

/* Every call esl-manager knows about, tracked rows first (they carry the most
   detail); one row per call_uuid. */
const collectRows = (src) => {
  const out = [];
  const tracked = src && src.tracked;
  if (tracked && typeof tracked.entries === "function") {
    for (const [uuid, data] of tracked.entries()) {
      if (!uuid) continue;
      let row;
      try {
        row = Object.assign({}, src.build(uuid, data));
      } catch (e) {
        continue;
      }
      row.other_leg_uuid = (data && data.other_leg_uuid) || "";
      row.status = snapshotStatus(data);
      row.source = "tracked";
      out.push(row);
    }
  }
  let bridges = [];
  try {
    const state = src && typeof src.getState === "function" ? src.getState() : null;
    bridges = (state && state.bridgeCalls) || [];
  } catch (e) {
    bridges = [];
  }
  for (const b of Array.isArray(bridges) ? bridges : []) {
    if (!b || !b.callerUniqueId) continue;
    out.push({
      call_uuid: b.callerUniqueId,
      b_leg_uuid: b.calledUniqueId || "",
      sip_call_id: b.sipCallId || b.xCid || "",
      caller_number: b.callerUser || "",
      called_number: b.calledUser || "",
      direction: b.direction || (isYes(b.calledDialed) ? "outbound" : "inbound"),
      call_type: b.call_type || "direct",
      domain: b.domain || "",
      agent_extension: b.agent_extension || b.calledUser || "",
      agent_name: b.agent_name || "",
      contact_uuid: b.contact_uuid || "",
      contact_name: b.contact_name || "",
      start_time: b.start_time || b.startTime || "",
      answered_time: b.answered_time || b.answeredTime || "",
      status: "answered",
      source: "bridge",
    });
  }
  return out;
};

/* Only the asker's company, only calls with a live leg (when verified), one
   row per call. */
const filterSnapshotRows = (rows, filter) => {
  const domain = normalizeDomain(filter && filter.domain);
  if (!domain) return [];
  const live = filter && filter.liveUuids instanceof Set ? filter.liveUuids : null;
  const seen = new Set();
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== "object") continue;
    const callUuid = low(row.call_uuid);
    if (!callUuid || seen.has(callUuid)) continue;
    if (normalizeDomain(row.domain) !== domain) continue;
    if (live) {
      const legs = [callUuid, low(row.b_leg_uuid), low(row.other_leg_uuid)];
      if (!legs.some((u) => u && live.has(u))) continue;
    }
    seen.add(callUuid);
    out.push(row);
    if (out.length >= MAX_ROWS) break;
  }
  return out;
};

const makeSnapshot = (opts) => {
  const log = (opts && opts.log) || ((...a) => console.log(...a));
  const warn = (opts && opts.warn) || ((...a) => console.warn(...a));
  const now = (opts && opts.now) || (() => Date.now());
  let cache = null; // {at, live: Set|null}
  let pending = null;
  let asks = 0;
  let lastSummary = 0;

  const liveChannels = async (src) => {
    const t = now();
    if (cache && t - cache.at < CACHE_MS) return cache.live;
    if (pending) return pending;
    pending = (async () => {
      let live = null;
      try {
        const esl = src && typeof src.esl === "function" ? src.esl() : null;
        if (esl && typeof esl.api === "function") {
          const parsed = parseShowChannels(await esl.api("show", "channels as json"));
          if (parsed) live = new Set(parsed.map((c) => low(c.uuid)).filter(Boolean));
        }
      } catch (e) {
        warn(`[${MARK}] show channels failed:`, (e && e.message) || e);
        live = null;
      }
      cache = { at: now(), live };
      return live;
    })();
    try {
      return await pending;
    } finally {
      pending = null;
    }
  };

  const liveSnapshot = async (src, req) => {
    const domain = normalizeDomain(req && req.domain);
    if (!domain) return { status: 400, verified: false, count: 0, rows: [], error: "domain is required", marker: MARK };
    const rows = collectRows(src);
    const live = await liveChannels(src);
    const kept = filterSnapshotRows(rows, { domain, liveUuids: live });
    asks += 1;
    const t = now();
    if (!lastSummary || t - lastSummary >= SUMMARY_EVERY_MS) {
      log(`[${MARK}] answered ${SUBJECT} domain=${domain} rows=${kept.length} verified=${live ? "yes" : "no"} (asks since last line: ${asks})`);
      lastSummary = t;
      asks = 0;
    }
    return { status: 200, verified: Boolean(live), count: kept.length, rows: kept, marker: MARK };
  };

  return { liveSnapshot, liveChannels };
};

/* Subscribe on esl-manager's own NATS connection. source() returns
   CallController.mcmLiveSnapshotSource(): {tracked, build, getState, esl}. */
const register = (opts) => {
  const nc = opts && opts.nc;
  const codec = opts && opts.codec;
  const source = opts && opts.source;
  if (!nc || typeof nc.subscribe !== "function") throw new Error("no NATS connection");
  if (!codec || typeof codec.decode !== "function") throw new Error("no codec");
  if (typeof source !== "function") throw new Error("no call source");
  const log = opts.log || ((...a) => console.log(...a));
  const warn = opts.warn || ((...a) => console.warn(...a));
  const snap = makeSnapshot({ log, warn, now: opts.now });
  const sub = nc.subscribe(SUBJECT);
  (async () => {
    try {
      for await (const m of sub) {
        let response;
        try {
          let req = {};
          try {
            req = codec.decode(m.data) || {};
          } catch (e) {
            req = {};
          }
          response = await snap.liveSnapshot(source(), req);
        } catch (e) {
          response = { status: 500, verified: false, count: 0, rows: [], error: (e && e.message) || "snapshot failed", marker: MARK };
        }
        try {
          m.respond(codec.encode({ response }));
        } catch (e) {
          warn(`[${MARK}] ${SUBJECT} respond failed:`, (e && e.message) || e);
        }
      }
    } catch (e) {
      warn(`[${MARK}] ${SUBJECT} subscription ended:`, (e && e.message) || e);
    }
  })();
  log(`[${MARK}] answering ${SUBJECT}`);
  return sub;
};

module.exports = {
  MARK,
  SUBJECT,
  CACHE_MS,
  register,
  makeSnapshot,
  collectRows,
  filterSnapshotRows,
  parseShowChannels,
  snapshotStatus,
  normalizeDomain,
};
