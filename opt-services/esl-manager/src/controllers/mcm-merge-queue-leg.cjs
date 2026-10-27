/* MCM_PARK_RECEIVED_V1 src port (24 Oct 2026): the leg index Park uses to find
   the agent's own leg of a RECEIVED call by that leg's own SIP Call-ID.
   Byte-for-byte the factory MCM_MERGE_QUEUE_LEG_V1 installed into
   lib/index.js on 20 Oct (server/services-104/merge-queue-leg/
   mcm-merge-queue-leg.js), exported for CallController.ts. */
"use strict";
module.exports = (((deps) => {
  /* MCM_MERGE_QUEUE_LEG_V1 (20 Oct 2026) - Merge finds the agent's own leg of
     a call the campaign queue delivered, by that leg's OWN SIP Call-ID.
     deps: T (store resolver), legacy (MCM_MERGE_INCOMING_V1 lookup), own (Set
     of legs that are the asker's own side), getState, esl() -> ESLController,
     log/warn. Everything here only reads; the one switch command it can send
     itself is uuid_getvar / show channels. */
  const MARK = "MCM_MERGE_QUEUE_LEG_V1";
  const legs = new Map();
  const MAX_LEGS = 5000;
  const log = deps.log || ((...a) => console.log(...a));
  const warn = deps.warn || ((...a) => console.warn(...a));
  const low = (v) => String(v == null ? "" : v).trim().toLowerCase();
  const clean = (v) => {
    const s = String(v == null ? "" : v).trim();
    return !s || s === "_undef_" || /^-ERR/i.test(s) ? "" : s;
  };
  const hdr = (e, k) => {
    const h = (e && e.headers) || [];
    for (let i = 0; i < h.length; i++) {
      if (h[i] && h[i].name === k) return h[i].value;
    }
    return null;
  };
  const domainOfName = (name) => {
    const n = String(name || "");
    if (n.includes(".invalid")) return "";
    const at = n.lastIndexOf("@");
    return at >= 0 ? low(n.slice(at + 1)) : "";
  };
  const domainOfPresence = (p) => {
    const s = String(p || "");
    const at = s.lastIndexOf("@");
    return at >= 0 ? low(s.slice(at + 1)) : "";
  };
  const rec = (uuid) => {
    let r = legs.get(uuid);
    if (!r) {
      if (legs.size >= MAX_LEGS) legs.delete(legs.keys().next().value);
      r = { ids: new Set(), doms: new Set(), name: "", presence: "" };
      legs.set(uuid, r);
    }
    return r;
  };
  const addDom = (r, d) => {
    const v = low(d);
    if (v && !v.includes(".invalid")) r.doms.add(v);
  };

  /* Every ESL event: remember each channel's own SIP Call-ID and which
     company domains it was seen in. The bridge event also tells us the
     domain of the call that delivered the OTHER leg (a queue/browser leg
     carries no domain of its own: <rnd>@<rnd>.invalid). */
  const note = (e) => {
    const uuid = String(hdr(e, "Unique-ID") || "").trim();
    if (!uuid) return;
    const type = String((e && e.type) || hdr(e, "Event-Name") || "");
    const state = String(hdr(e, "Channel-State") || "");
    if (type === "CHANNEL_DESTROY" || state === "CS_DESTROY") {
      setTimeout(() => legs.delete(uuid), 30000);
      return;
    }
    const r = rec(uuid);
    const name = hdr(e, "Channel-Name");
    if (name) {
      r.name = String(name);
      addDom(r, domainOfName(name));
    }
    for (const k of ["variable_sip_call_id", "variable_sip_outgoing_call_id"]) {
      const v = clean(hdr(e, k));
      if (v) r.ids.add(v);
    }
    const presence = hdr(e, "variable_presence_id") || hdr(e, "Channel-Presence-ID");
    if (presence) {
      r.presence = String(presence);
      addDom(r, domainOfPresence(presence));
    }
    const xd = hdr(e, "variable_sip_h_X-Domain") || hdr(e, "variable_sip_h_x-domain");
    for (const k of ["variable_dialed_domain", "variable_domain_name"]) addDom(r, hdr(e, k));
    addDom(r, xd);
    if (type === "CHANNEL_BRIDGE") {
      const other = String(hdr(e, "Other-Leg-Unique-ID") || "").trim();
      if (other && xd) addDom(rec(other), xd);
    }
  };

  const bridgeOf = (uuid) =>
    (((deps.getState() || {}).bridgeCalls) || []).find(
      (c) => c && (c.callerUniqueId === uuid || c.calledUniqueId === uuid),
    );
  const nameOf = (uuid) => {
    const r = legs.get(uuid);
    if (r && r.name) return r.name;
    const b = bridgeOf(uuid);
    if (!b) return "";
    return (b.callerUniqueId === uuid ? b.callerchannelName : b.calledchannelName) || "";
  };
  /* The asker's own side: a browser contact leg, or their extension in
     their own domain (an extension number alone is not enough - another
     company can have the same extension, as on 20 Oct). */
  const ownName = (name, owner, dom) => {
    const n = low(name);
    if (!n) return false;
    if (n.includes(".invalid")) return true;
    if (!owner) return false;
    if (dom) return n.includes(`/${low(owner)}@${dom}`) || n.includes(`/${low(owner)}_`);
    return n.includes(`/${low(owner)}@`);
  };
  const inTenant = (uuid, dom, extra) => {
    if (!dom) return true;
    const r = legs.get(uuid);
    if (r && r.doms.has(dom)) return true;
    const b = bridgeOf(uuid);
    if (b && low(b.domain) === dom) return true;
    return (extra || []).some((d) => low(d) === dom);
  };
  const markOwn = (uuid) => {
    deps.own.add(uuid);
    setTimeout(() => deps.own.delete(uuid), 60000);
  };

  const fromLegs = (wanted, owner, dom) => {
    for (const [uuid, r] of legs.entries()) {
      if (!r.ids.has(wanted)) continue;
      if (!inTenant(uuid, dom)) {
        warn(`[${MARK}] Call-ID ${wanted} is leg ${uuid} but that leg was never seen in ${dom} - not used`);
        return "";
      }
      return uuid;
    }
    return "";
  };

  const getvar = async (uuid, k) => clean(await deps.esl().api("uuid_getvar", `${uuid} ${k}`));

  const askSwitch = async (wanted, owner, dom) => {
    let rows = [];
    try {
      const raw = await deps.esl().api("show", "channels as json");
      rows = (JSON.parse(String(raw || "{}")).rows || []).filter(Boolean);
    } catch (e) {
      warn(`[${MARK}] show channels failed`, e);
      return "";
    }
    const cands = rows
      .filter((r) => {
        const n = low(r.name);
        if (n.includes(".invalid")) return true;
        if (!dom) return true;
        return n.includes(`@${dom}`) || low(r.presence_id).endsWith(`@${dom}`);
      })
      .slice(0, 200);
    for (const r of cands) {
      const uuid = String(r.uuid || "").trim();
      if (!uuid) continue;
      const id = await getvar(uuid, "sip_call_id");
      if (id !== wanted) continue;
      const partner = (await getvar(uuid, "bridge_uuid")) || (await getvar(uuid, "signal_bond"));
      const evidence = [
        domainOfName(r.name),
        domainOfPresence(r.presence_id),
        await getvar(uuid, "sip_h_X-Domain"),
        await getvar(uuid, "dialed_domain"),
        await getvar(uuid, "domain_name"),
        partner ? await getvar(partner, "sip_h_X-Domain") : "",
      ];
      if (!inTenant(uuid, dom, evidence)) {
        warn(`[${MARK}] switch: Call-ID ${wanted} is leg ${uuid} (${r.name}) but not in ${dom} - not used`);
        return "";
      }
      const lr = rec(uuid);
      lr.ids.add(wanted);
      if (r.name) lr.name = String(r.name);
      evidence.forEach((d) => addDom(lr, d));
      return uuid;
    }
    return "";
  };

  /* Resolve the asker's leg for one SIP Call-ID. Order: the leg whose own
     Call-ID it is (events), the store (unchanged T), the 7 Oct lookup
     (unchanged), then the switch itself. */
  const resolve = async (sipCallId, owner, requesterDomain) => {
    const wanted = String(sipCallId || "").trim();
    if (!wanted) return "";
    const dom = low(requesterDomain);
    const byLeg = fromLegs(wanted, owner, dom);
    if (byLeg) {
      markOwn(byLeg);
      log(`[${MARK}] Call-ID ${wanted} is the asker's own leg ${byLeg} (${nameOf(byLeg) || "?"})`);
      return byLeg;
    }
    const t = deps.T(wanted, owner);
    if (t) {
      if (ownName(nameOf(t), owner, dom)) markOwn(t);
      return t;
    }
    const legacy = await deps.legacy(wanted, requesterDomain);
    if (legacy) return legacy;
    const sw = await askSwitch(wanted, owner, dom);
    if (sw) {
      markOwn(sw);
      log(`[${MARK}] switch says Call-ID ${wanted} is the asker's own leg ${sw}`);
      return sw;
    }
    log(`[${MARK}] Call-ID ${wanted}: no leg found (events, store, switch)`);
    return "";
  };

  /* One press of Merge sometimes arrives twice (20 Oct 09:37:46). */
  const seen = new Map();
  const duplicate = (data) => {
    const key = [data && data.callerSipCallId, data && data.childSipCallId, data && data.callerUniqueId, data && data.childUniqueId]
      .map((v) => String(v || "").trim())
      .join("|");
    if (key === "|||") return false;
    const now = Date.now();
    for (const [k, at] of seen) if (now - at > 5000) seen.delete(k);
    if (seen.has(key)) {
      log(`[${MARK}] same merge request again within 5 s - ignored (${key})`);
      return true;
    }
    seen.set(key, now);
    return false;
  };

  /* When the second call's own leg is still bridged to a queue loopback
     (loopback bow-out not done yet), "-bleg" would move loopback-b out from
     under the queue script. Move the real caller on the far side of the
     loopback pair instead; the outcome for the agent's own leg is the same
     as with -bleg (it ends when its partner leaves). Anything unexpected:
     keep the original command. */
  const childArg = async (uuid, def, confId) => {
    try {
      if (!/ -bleg /.test(def)) return def;
      const p = (await getvar(uuid, "bridge_uuid")) || (await getvar(uuid, "signal_bond"));
      if (!p) return def;
      const pn = await getvar(p, "channel_name");
      if (!/^loopback\//.test(pn)) return def;
      const other = await getvar(p, "other_loopback_leg_uuid");
      if (!other) return def;
      const c = (await getvar(other, "bridge_uuid")) || (await getvar(other, "signal_bond"));
      if (!c || c === p || c === uuid) return def;
      const cn = await getvar(c, "channel_name");
      if (!cn || /^loopback\//.test(cn)) return def;
      log(`[${MARK}] child ${uuid} is bridged to ${pn} (${p}); moving the caller ${cn} (${c}) into ${confId}`);
      return `${c} ${confId} XML conference`;
    } catch (e) {
      warn(`[${MARK}] loopback check failed - using ${def}`, e);
      return def;
    }
  };

  return { MARK, note, resolve, duplicate, childArg, _legs: legs };
}));
