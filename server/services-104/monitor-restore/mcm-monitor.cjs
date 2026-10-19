"use strict";
/*
 * MCM_MONITOR_RESTORE_V1 - supervisor Listen / Whisper / Barge (Join) / Takeover
 * for esl-manager, as one self-contained CommonJS module.
 *
 * Installed as /opt/esl-manager/lib/mcm-monitor.cjs and registered from the
 * compiled lib/index.js (NatsController.init) by two marked insertions:
 *     register({ nc, codec, esl })
 * where nc is the live NATS connection, codec its JSONCodec and esl a getter
 * returning the webpack module that exports { ESLController, fsServer }.
 *
 * Request (NATS request/reply on "callcenter.monitor", sent by socket-api's
 * "call-monitor" socket event and by its internal POST /api/v1/monitor-call):
 *   mode | code | action   listen|whisper|barge|join|takeover|intercept or *87|*86|*88|*89
 *   domain                 tenant domain   (socket-api: from the verified token)
 *   supervisor_extension   supervisor ext  (socket-api: from the verified token)
 *   call_uuid | target_uuid | uuid    any leg of the call (optional if agent_extension)
 *   agent_extension | target_extension  the agent on that call (optional if a uuid)
 *   require_held           takeover only when the agent's leg is on hold
 * Reply: { response: { ok, error?, mode, code, target_uuid, agent_extension,
 *          via_uuid, supervisor_extension, domain, devices, marker } }
 *
 * Ported from MonitorController.ts (Sep 14, the newest) and the compiled
 * monitorv2 snippet (Sep 10, sw = t(535).ESLController fix), with these
 * corrections, each covered by tests/monitor.test.cjs:
 *  1. Whisper reached the CUSTOMER. FreeSWITCH 1.10.12 (mod_dptools, checked
 *     by disassembly on this switch) maps eavesdrop_whisper_aleg -> ED_MUX_READ
 *     (0x1) and eavesdrop_whisper_bleg -> ED_MUX_WRITE (0x2); libfreeswitch
 *     mixes 0x1 into the target's READ stream (what its far end hears) and
 *     0x2 into its WRITE stream (what the target's own phone plays). On the
 *     agent's leg, whisper = whisper_bleg only; barge = both.
 *  2. Browser agent legs are named sofia/internal/<rnd>@<rnd>.invalid, so the
 *     old name-only parser never recognised the agent's side of a campaign
 *     call. The extension/domain now also come from presence_id and, failing
 *     that, from dialed_user / dialed_domain on the leg.
 *  3. The partner leg is found by call_uuid (FreeSWITCH sets both legs of a
 *     bridge to the same call_uuid) and, failing that, by bridge_uuid /
 *     signal_bond on the given leg.
 *  4. call_uuid + agent_extension are used together: the uuid finds the call,
 *     the extension picks (and must match) the agent's leg.
 *  5. The supervisor's phone is every device that supervisor has registered in
 *     this domain (as the park ring-back does), falling back to <ext>_web.
 *     No caller-supplied endpoint or fsServer is honoured.
 *  6. ESL calls have a timeout, an unconnected switch is reported, and each
 *     NATS request is answered independently.
 */

const MARK = "MCM_MONITOR_RESTORE_V1";
const SUBJECT = "callcenter.monitor";

const MONITOR_STAR_CODES = { "*87": "listen", "*86": "whisper", "*88": "barge", "*89": "takeover" };
const MODE_CODES = { listen: "*87", whisper: "*86", barge: "*88", takeover: "*89" };
const MODE_ALIASES = {
  listen: "listen", monitor: "listen", spy: "listen", eavesdrop: "listen",
  whisper: "whisper", coach: "whisper",
  barge: "barge", join: "barge", conference: "barge",
  takeover: "takeover", intercept: "takeover", steal: "takeover",
};

/* eavesdrop_* variables per mode on the supervisor's leg, eavesdropping the
   AGENT's leg. See note 1 above. */
const MONITOR_MODE_VARS = {
  listen: { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "false", eavesdrop_whisper_bleg: "false" },
  whisper: { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "false", eavesdrop_whisper_bleg: "true" },
  barge: { eavesdrop_enable_dtmf: "false", eavesdrop_whisper_aleg: "true", eavesdrop_whisper_bleg: "true" },
  takeover: {},
};
const MODE_CALLER_NAME = { listen: "Listen", whisper: "Whisper", barge: "Barge", takeover: "Takeover" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT_RE = /^\d{3,6}$/;
const DOMAIN_RE = /^[a-z0-9][a-z0-9.-]{0,253}$/i;
const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const REG_USER_RE = /^[0-9A-Za-z_]{1,40}$/;
const API_TIMEOUT_MS = 5000;
const MAX_DEVICES = 6;
const MAX_IDENTIFY = 60;

const str = (v) => (v == null ? "" : String(v));

const normalizeDomain = (value) =>
  str(value).trim().toLowerCase().split(";")[0].split(":")[0].trim();

/** "1000_web" / "1000_p2" / "sip:1000@x" -> "1000" */
const normalizeExtension = (value) =>
  str(value).trim().replace(/^sip:/i, "").split("@")[0].replace(/_(web|mobile|pstn|hw|p\d{1,3})$/i, "");

/** A domain that can name a tenant: not empty, not an IP, not a WebRTC ".invalid" host. */
const tenantDomain = (value) => {
  const d = normalizeDomain(value);
  if (!d || !DOMAIN_RE.test(d) || IP_RE.test(d) || /\.invalid$/.test(d) || d === "invalid") return "";
  return d;
};

const resolveMonitorMode = (value) => {
  const raw = str(value).trim().toLowerCase();
  if (!raw) return null;
  if (MONITOR_STAR_CODES[raw]) return MONITOR_STAR_CODES[raw];
  const star = raw.slice(0, 3);
  if (raw.charAt(0) === "*" && MONITOR_STAR_CODES[star]) return MONITOR_STAR_CODES[star];
  return MODE_ALIASES[raw] || null;
};

/** "sofia/internal/1000_p1@dom:5061" -> {ext:"1000", domain:"dom"}; carrier / browser legs -> "" */
const parseChannelName = (name) => {
  const s = str(name);
  const at = s.lastIndexOf("@");
  if (at < 0 || s.indexOf("/") < 0) return { ext: "", domain: "" };
  const domain = tenantDomain(s.slice(at + 1));
  const user = (s.slice(0, at).split("/").pop() || "");
  const ext = normalizeExtension(user);
  if (!domain || !EXT_RE.test(ext)) return { ext: "", domain: "" };
  return { ext, domain };
};

/** presence_id "1000_web@dom" -> {ext:"1000", domain:"dom"} */
const parseUserAtDomain = (value) => {
  const s = str(value).trim();
  const at = s.lastIndexOf("@");
  if (at < 1) return { ext: "", domain: "" };
  const ext = normalizeExtension(s.slice(0, at));
  const domain = tenantDomain(s.slice(at + 1));
  if (!domain || !EXT_RE.test(ext)) return { ext: "", domain: "" };
  return { ext, domain };
};

/** Body of `show channels as json` -> channel list. Never throws. */
const parseShowChannels = (body) => {
  const text = str(body).trim();
  if (!text || text.indexOf("-ERR") === 0) return [];
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { return []; }
  const rows = Array.isArray(parsed && parsed.rows) ? parsed.rows : [];
  return rows
    .filter((row) => row && typeof row === "object" && row.uuid)
    .map((row) => {
      const name = str(row.name);
      const byName = parseChannelName(name);
      const byPresence = parseUserAtDomain(row.presence_id);
      const who = byName.ext ? byName : byPresence;
      return {
        uuid: str(row.uuid).toLowerCase(),
        call_uuid: str(row.call_uuid).toLowerCase(),
        name,
        presence_id: str(row.presence_id),
        direction: str(row.direction),
        state: str(row.state),
        callstate: str(row.callstate),
        cid_num: str(row.cid_num),
        dest: str(row.dest),
        extension: who.ext,
        domain: who.domain,
        source: byName.ext ? "name" : byPresence.ext ? "presence" : "",
      };
    });
};

/** Body of `show registrations as json` -> dial strings for this supervisor. */
const supervisorDevices = (body, supervisor, domain) => {
  let rows = [];
  try {
    const parsed = JSON.parse(str(body) || "{}");
    rows = Array.isArray(parsed && parsed.rows) ? parsed.rows : [];
  } catch (e) {
    rows = [];
  }
  const re = new RegExp("^" + supervisor + "(_web|_hw|_mobile|_p\\d{1,3})?$");
  const seen = new Set();
  for (const row of rows) {
    const user = str(row && row.reg_user).trim();
    if (!REG_USER_RE.test(user) || !re.test(user)) continue;
    if (normalizeDomain(row && row.realm) !== domain) continue;
    seen.add(user);
    if (seen.size >= MAX_DEVICES) break;
  }
  return Array.from(seen).map((u) => "user/" + u + "@" + domain);
};

const callRank = (c) => {
  const cs = str(c.callstate).toUpperCase();
  const st = str(c.state).toUpperCase();
  if (cs === "ACTIVE" && st.indexOf("EXECUTE") >= 0) return 0;
  if (cs === "ACTIVE") return 1;
  if (cs === "HELD" || cs === "UNHELD") return 2;
  if (cs === "EARLY" || cs === "RINGING") return 5;
  return 9;
};
const byRank = (a, b) => callRank(a) - callRank(b);

/** Every leg of the call `hit` belongs to (FreeSWITCH gives bridged legs one call_uuid). */
const callLegs = (channels, hit) => {
  const ids = new Set([hit.uuid]);
  if (hit.call_uuid) ids.add(hit.call_uuid);
  return channels.filter(
    (c) => ids.has(c.uuid) || (c.call_uuid && ids.has(c.call_uuid)),
  );
};

/**
 * The ESL command that rings the supervisor and, once answered, attaches them
 * to the agent's leg. "&app(args)" runs on the originated leg after answer.
 */
const buildMonitorOriginate = (input) => {
  const mode = resolveMonitorMode(input.mode);
  if (!mode) throw new Error("unknown mode");
  const supervisor = normalizeExtension(input.supervisorExtension);
  if (!EXT_RE.test(supervisor)) throw new Error("supervisor extension is required");
  const domain = tenantDomain(input.domain);
  if (!domain) throw new Error("domain is required");
  const target = str(input.targetUuid).trim().toLowerCase();
  if (!UUID_RE.test(target)) throw new Error("target uuid is required");
  const devices = (Array.isArray(input.devices) ? input.devices : []).filter((d) =>
    new RegExp("^user/" + supervisor + "(_web|_hw|_mobile|_p\\d{1,3})?@" + domain.replace(/\./g, "\\.") + "$").test(d),
  );
  const endpoint = devices.length ? devices.join(",") : "user/" + supervisor + "_web@" + domain;
  const callerNumber = EXT_RE.test(normalizeExtension(input.agentExtension)) ? normalizeExtension(input.agentExtension) : "monitor";
  const vars = Object.assign(
    {
      origination_caller_id_name: MODE_CALLER_NAME[mode],
      origination_caller_id_number: callerNumber,
      "sip_h_X-Domain": domain,
      "sip_h_X-Monitor": mode,
      "sip_h_X-MonitorTarget": target,
      monitor_mode: mode,
      monitor_target_uuid: target,
      monitor_supervisor: supervisor,
      monitor_marker: MARK,
      ignore_early_media: "true",
      originate_timeout: "30",
      hangup_after_bridge: "true",
    },
    MONITOR_MODE_VARS[mode],
  );
  const varBlock = Object.keys(vars).map((k) => k + "=" + vars[k]).join(",");
  // takeover: the supervisor is bridged to the agent's PARTNER (the customer)
  // and the agent's leg is dropped (intercept -bleg <agent leg>).
  const app = mode === "takeover" ? "&intercept(-bleg " + target + ")" : "&eavesdrop(" + target + ")";
  return { command: "originate", arg: "{" + varBlock + "}" + endpoint + " " + app, mode, endpoint, target, devices: devices.length };
};

const varValue = (raw) => {
  const v = str(raw).trim();
  if (!v || v === "_undef_" || v.indexOf("-ERR") === 0 || v.indexOf("-USAGE") === 0) return "";
  return v;
};

const withTimeout = (promise, ms, fallback) =>
  new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; resolve(fallback); } }, ms);
    Promise.resolve(promise).then(
      (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } },
      () => { if (!done) { done = true; clearTimeout(timer); resolve(fallback); } },
    );
  });

/** Resolve the ESL module: { ESLController, fsServer } (or a test double). */
const eslOf = (esl) => {
  const mod = typeof esl === "function" ? esl() : esl;
  const ctl = mod && (mod.ESLController || mod);
  if (!ctl || typeof ctl.api !== "function" || typeof ctl.event !== "function") return null;
  return { ctl, fsServer: mod && mod.fsServer !== undefined ? mod.fsServer : undefined };
};

const fail = (error, extra) => Object.assign({ ok: false, error, marker: MARK }, extra || {});

/**
 * Validate, find the agent's leg, prove the tenant, ring the supervisor.
 * `esl` is the ESL module (or a getter); nothing else is touched.
 */
async function monitorCall(data, esl) {
  const req = data && typeof data === "object" ? data : {};
  const sw = eslOf(esl);
  if (!sw) return fail("the call manager has no switch connection");
  const limit = Number(process.env.MCM_MONITOR_API_TIMEOUT_MS) > 0 ? Number(process.env.MCM_MONITOR_API_TIMEOUT_MS) : API_TIMEOUT_MS;
  const api = (cmd, arg) => withTimeout(sw.ctl.api(cmd, arg || "", sw.fsServer), limit, "");
  const getvar = async (uuid, name) => varValue(await api("uuid_getvar", uuid + " " + name));

  const mode = resolveMonitorMode(req.mode || req.code || req.action);
  if (!mode) return fail("mode must be listen, whisper, barge or takeover");
  const domain = tenantDomain(req.domain);
  if (!domain) return fail("domain is required");
  const supervisor = normalizeExtension(req.supervisor_extension || req.extension);
  if (!EXT_RE.test(supervisor)) return fail("supervisor extension is required");

  const rawUuid = str(req.target_uuid || req.call_uuid || req.uuid).trim().toLowerCase();
  const rawExt = str(req.agent_extension || req.target_extension).trim();
  const agentExt = rawExt ? normalizeExtension(rawExt) : "";
  if (rawUuid && !UUID_RE.test(rawUuid)) return fail("target uuid is malformed");
  if (rawExt && !EXT_RE.test(agentExt)) return fail("agent extension is malformed");
  if (!rawUuid && !agentExt) return fail("target uuid or agent extension is required");

  const channels = parseShowChannels(await api("show channels as json", ""));
  if (channels.length === 0) return fail("no live calls on the switch");

  /* Fill in who a leg belongs to when neither its name nor presence_id says
     (dialed_user / dialed_domain are set by the user/ endpoint). */
  const identify = async (c) => {
    if (c.extension) return c;
    const user = await getvar(c.uuid, "dialed_user");
    if (!user) return c;
    const dom = tenantDomain(await getvar(c.uuid, "dialed_domain"));
    const ext = normalizeExtension(user);
    if (dom && EXT_RE.test(ext)) Object.assign(c, { extension: ext, domain: dom, source: "dialed" });
    return c;
  };

  let target = null;
  let via = null;
  if (rawUuid) {
    const hit = channels.find((c) => c.uuid === rawUuid);
    if (!hit) return fail("target call not found in your company");
    let legs = callLegs(channels, hit);
    if (legs.length < 2) {
      for (const name of ["bridge_uuid", "signal_bond"]) {
        const other = (await getvar(hit.uuid, name)).toLowerCase();
        const partner = UUID_RE.test(other) ? channels.find((c) => c.uuid === other) : null;
        if (partner && legs.indexOf(partner) < 0) { legs = legs.concat(partner); break; }
      }
    }
    for (const c of legs) await identify(c);
    if (legs.some((c) => c.domain === domain && c.extension === supervisor)) {
      return fail("you cannot monitor your own call");
    }
    let agents = legs.filter((c) => c.extension && c.domain === domain);
    if (agentExt) agents = agents.filter((c) => c.extension === agentExt);
    if (agents.length) {
      // the leg that was named, when it is an agent's leg; otherwise the best-placed one
      target = agents.indexOf(hit) >= 0 ? hit : agents.slice().sort(byRank)[0];
      via = target === hit ? null : hit;
    } else if (agentExt) {
      return fail("that agent is not on this call");
    } else if (mode === "listen") {
      // Listening is silent: the named leg itself will do once its tenant is proven.
      target = hit;
    } else {
      return fail("could not find the agent's side of this call; send agent_extension");
    }
  } else {
    let mine = channels.filter((c) => c.domain === domain && c.extension === agentExt);
    if (mine.length === 0) {
      // Only then ask the switch about legs it could not name (bounded).
      const unnamed = channels.filter((c) => !c.extension).slice(0, MAX_IDENTIFY);
      for (const c of unnamed) await identify(c);
      mine = channels.filter((c) => c.domain === domain && c.extension === agentExt);
    }
    if (mine.length === 0) return fail("that agent is not on a call");
    target = mine.slice().sort(byRank)[0];
  }

  /* Tenant proof on the leg we act on (and on the leg we were given, when
     different). The router stamps sip_h_X-Domain; any value naming another
     tenant refuses. A leg with no proof at all refuses. */
  const prove = async (c) => {
    const x = tenantDomain(await getvar(c.uuid, "sip_h_X-Domain"));
    if (x) return x;
    if (c.domain) return c.domain;
    return tenantDomain(await getvar(c.uuid, "dialed_domain"));
  };
  const provenTarget = await prove(target);
  const provenVia = via ? await prove(via) : domain;
  if (provenTarget !== domain || (via && provenVia && provenVia !== domain)) {
    console.warn(
      "[" + MARK + "] refused: tenant mismatch requested=" + domain + " target=" + (provenTarget || "unknown") +
        (via ? " via=" + (provenVia || "unknown") : "") + " uuid=" + target.uuid,
    );
    return fail("target call not found in your company");
  }

  const targetExt = target.extension || "";
  if (targetExt && targetExt === supervisor) return fail("you cannot monitor your own call");
  if (req.require_held === true || req.require_held === "true") {
    if (str(target.callstate).toUpperCase() !== "HELD") return fail("that call is not on hold");
  }

  const devices = supervisorDevices(await api("show registrations as json", ""), supervisor, domain);
  let originate;
  try {
    originate = buildMonitorOriginate({
      mode, supervisorExtension: supervisor, domain, targetUuid: target.uuid, agentExtension: targetExt, devices,
    });
  } catch (err) {
    return fail(err.message);
  }
  const by = str(req.requested_by).replace(/[^0-9A-Za-z_-]/g, "").slice(0, 64) || "?";
  console.log(
    "[" + MARK + "] " + mode + ": supervisor=" + supervisor + " target=" + target.uuid + " (" + (targetExt || target.name) + ")" +
      (via ? " via=" + via.uuid : "") + " domain=" + domain + " devices=" + (originate.devices || "web-fallback") + " by=" + by,
  );
  let sent;
  try {
    sent = await sw.ctl.event({ command: originate.command, arg: originate.arg, fsServer: sw.fsServer }, (result) => {
      let body = "";
      try { body = typeof (result && result.getBody) === "function" ? result.getBody() : (result && result.body) || result; } catch (e) { body = ""; }
      console.log("[" + MARK + "] " + mode + " originate result target=" + target.uuid + ": " + str(body).trim().slice(0, 120));
    });
  } catch (err) {
    return fail("the switch refused the request");
  }
  if (sent === false) return fail("the call manager is not connected to the switch");

  return {
    ok: true,
    marker: MARK,
    mode,
    code: MODE_CODES[mode],
    target_uuid: target.uuid,
    agent_extension: targetExt,
    via_uuid: via ? via.uuid : "",
    supervisor_extension: supervisor,
    domain,
    devices: originate.devices || 1,
  };
}

/* ── NATS ────────────────────────────────────────────────────────────────── */
const registered = new WeakSet();

/**
 * Subscribe callcenter.monitor on this NATS connection (once per connection;
 * NatsController.init runs again after a reconnect and registers again).
 */
function register(opts) {
  const nc = opts && opts.nc;
  if (!nc || typeof nc.subscribe !== "function") throw new Error("no NATS connection");
  if (registered.has(nc)) return false;
  registered.add(nc);
  const codec = opts.codec && typeof opts.codec.decode === "function" ? opts.codec : {
    decode: (b) => JSON.parse(Buffer.from(b).toString("utf8")),
    encode: (o) => Buffer.from(JSON.stringify(o)),
  };
  const esl = opts.esl;
  const sub = nc.subscribe(SUBJECT);
  console.log("[" + MARK + "] answering " + SUBJECT + " (listen, whisper, barge, takeover)");
  const answer = async (m) => {
    let response;
    try {
      response = await monitorCall(codec.decode(m.data), esl);
    } catch (err) {
      response = fail((err && err.message) || "monitor failed");
    }
    try {
      m.respond(codec.encode({ response }));
    } catch (err) {
      console.warn("[" + MARK + "] respond failed:", (err && err.message) || err);
    }
  };
  (async () => {
    for await (const m of sub) answer(m);
  })().catch((err) => console.warn("[" + MARK + "] subscription ended:", (err && err.message) || err));
  return true;
}

module.exports = {
  MARK,
  SUBJECT,
  MONITOR_STAR_CODES,
  MONITOR_MODE_VARS,
  MODE_CODES,
  normalizeDomain,
  normalizeExtension,
  tenantDomain,
  resolveMonitorMode,
  parseChannelName,
  parseUserAtDomain,
  parseShowChannels,
  supervisorDevices,
  buildMonitorOriginate,
  monitorCall,
  register,
};
