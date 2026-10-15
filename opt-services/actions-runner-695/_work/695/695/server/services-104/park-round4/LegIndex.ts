/* MCM_PARK_ROUND4_LEG_INDEX (Call Park, round 4)

   Which switch leg is a phone's OWN leg, found by the SIP Call-ID the phone
   knows. Until round 4 Park could only find calls the browser had placed
   itself (the bridge record holds the CALLER leg's Call-ID). A call the switch
   placed to the browser - an inbound DID, an internal call received, a queue
   call - has a Call-ID FreeSWITCH made for the leg towards the browser, which
   nothing recorded, so Park failed with "cannot resolve leg".

   This module keeps, for every live leg:
     sip_call_id (the leg's own Call-ID, "@host" removed) -> the leg
     sip_h_X-cid                                         -> every leg carrying it
   fed by the ESL events (CHANNEL_CREATE / ANSWER / CALLSTATE / BRIDGE add,
   CHANNEL_DESTROY removes), and rebuilt from `show channels as json` when
   esl-manager starts and every time the ESL connection comes back.

   Everything else here is pure (no switch, no network) so it can be unit
   tested: the one suffix normaliser (_web, _hw, _pN), the side test, the
   leg's own identity, the tenant normaliser, the ring-back plan and the lot
   parser. No imports, so ESLController and CallController can both use it. */

export const USER_SUFFIX = /_(web|hw|p\d+)$/;

/** 1000_web, 1000_hw, 1000_p2 -> 1000. The one place suffixes are removed. */
export const stripUserSuffix = (value?: string | null): string =>
  String(value || "")
    .trim()
    .replace(USER_SUFFIX, "");

const decode = (value?: string | null): string => {
  const text = String(value || "").trim();
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** The login in "1000_web@host", "1000%40host", "sofia/internal/1000@host", "sip:1000@host". */
export const userPart = (value?: string | null): string => {
  const text = decode(value);
  const last = text.split("/").pop() || "";
  return stripUserSuffix(last.split("@")[0].replace(/^sips?:/, ""));
};

/** The host in "1000@host", "1000%40host;params"; "" when there is none. */
export const hostPart = (value?: string | null): string => {
  const text = decode(value);
  const at = text.indexOf("@");
  return at >= 0 ? text.slice(at + 1).split(/[;>\s]/)[0] : "";
};

/** Tenants compared as the same name however they are spelled: case, port, trailing dot. */
export const normalizeDomain = (value?: string | null): string =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/\.+$/, "");

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The side test: a channel named after the person, with or without a device suffix. */
export const isOwnersChannel = (channel?: string | null, owner?: string | null): boolean => {
  const who = stripUserSuffix(owner);
  if (!who) return false;
  return new RegExp(`/${escapeRe(who)}(_web|_hw|_p\\d+)?@`).test(decode(channel));
};

/** A leg towards a browser: its contact is <random>.invalid. */
export const isBrowserChannel = (channel?: string | null): boolean => decode(channel).includes(".invalid");

export interface LegVars {
  direction?: string;
  channel_name?: string;
  sip_from_user?: string;
  dialed_user?: string;
  presence_id?: string;
  cc_agent?: string;
  agent_extension?: string;
}

/** Whose leg this is, judged from the leg's OWN identity only.

    direction "inbound" on the switch = the phone opened this leg (a call it
    placed): its login is the From user.
    direction "outbound" = the switch opened this leg towards the phone (a call
    it received): the login it was dialled as (dialed_user / presence_id), or
    for a queue / campaign leg the agent it rings (cc_agent, agent_extension).
    On such a leg sip_from_user names the CALLER, so it is never read.

    Never variables that describe the other party: on an internal call the
    caller's leg can carry the callee's dialed_user and presence. */
export function ownIdentity(vars: LegVars): { user: string; from: string } {
  const direction = String(vars?.direction || "").trim().toLowerCase();
  const channel = decode(vars?.channel_name);
  const userFacing = isBrowserChannel(channel) || channel.startsWith("sofia/internal/");
  const pick = (pairs: Array<[string, string | undefined]>) => {
    for (const [from, value] of pairs) {
      const user = userPart(value);
      if (user) return { user, from };
    }
    return { user: "", from: "none" };
  };
  if (direction === "inbound") {
    return pick([
      ["sip_from_user", vars?.sip_from_user],
      ["channel_name", isBrowserChannel(channel) ? "" : channel],
      ["presence_id", vars?.presence_id],
    ]);
  }
  if (direction === "outbound") {
    return pick([
      ["dialed_user", vars?.dialed_user],
      ["presence_id", vars?.presence_id],
      ["cc_agent", userFacing ? vars?.cc_agent : ""],
      ["agent_extension", userFacing ? vars?.agent_extension : ""],
    ]);
  }
  return { user: "", from: "direction unknown" };
}

export interface ReturnTiming {
  timeout: number;
  retry: number;
  ring: number;
  attempts: number;
  lastResort: number;
}

/** After a restart: which ring-back is next for a call parked `elapsed`
    seconds ago, and in how many seconds. null = none (every attempt is past,
    or the switch's own last resort is about to fire). */
export function returnPlan(elapsed: number, t: ReturnTiming): { attempt: number; delay: number } | null {
  const since = Number.isFinite(elapsed) && elapsed > 0 ? Math.floor(elapsed) : 0;
  if (since < t.timeout) return { attempt: 1, delay: t.timeout - since };
  const attempt = Math.floor((since - t.timeout) / (t.retry + t.ring)) + 1;
  if (attempt > t.attempts) return null;
  if (t.lastResort - since < t.ring + 5) return null;
  return { attempt, delay: 5 };
}

/** Every parked call in a `valet_info` reply (all lots). */
export function parseValetLots(xml: string): Array<{ lot: string; slot: string; uuid: string }> {
  const out: Array<{ lot: string; slot: string; uuid: string }> = [];
  const attr = (tag: string, name: string) => {
    const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
    return m ? m[1] : "";
  };
  const lotRe = /<lot\b[^>]*>[\s\S]*?<\/lot>/g;
  let m: RegExpExecArray | null;
  while ((m = lotRe.exec(String(xml || "")))) {
    const lot = attr(m[0].slice(0, m[0].indexOf(">") + 1), "name");
    if (!lot) continue;
    const extRe = /<extension\b([^>]*?)(?:\/>|>([^<]*)<\/extension>)/g;
    let e: RegExpExecArray | null;
    while ((e = extRe.exec(m[0]))) {
      const open = `<extension${e[1]}>`;
      const slot = (attr(open, "name") || e[2] || "").trim();
      const uuid = attr(open, "uuid").trim();
      if (slot && uuid) out.push({ lot, slot, uuid });
    }
  }
  return out;
}

type Api = (command: string, arg?: string) => Promise<string>;

interface Leg {
  uuid: string;
  callId: string;
  xcid: string;
  channel: string;
  seen: number;
}

const INDEXED_EVENTS = new Set(["CHANNEL_CREATE", "CHANNEL_ANSWER", "CHANNEL_CALLSTATE", "CHANNEL_BRIDGE"]);

const header = (event: any, name: string): string => {
  try {
    const value = event?.getHeader?.(name);
    if (value !== undefined && value !== null) return String(value);
  } catch {
    /* modesl throws for a missing header */
  }
  if (Array.isArray(event?.headers)) {
    const found = event.headers.find((item: any) => item?.name === name);
    if (found) return String(found.value ?? "");
  }
  return "";
};

/** A Call-ID or X-cid as stored: "@host" removed; switch "no value" answers are "". */
export const cleanId = (value?: string | null): string => {
  const text = String(value || "").trim();
  if (!text || text === "_undef_" || text.startsWith("-ERR")) return "";
  return text.split("@")[0];
};

export class LegIndex {
  private static legs = new Map<string, Leg>();
  private static byCallId = new Map<string, Set<string>>();
  private static byXcid = new Map<string, Set<string>>();
  private static lastRebuild = 0;

  private static link(map: Map<string, Set<string>>, key: string, uuid: string) {
    if (!key) return;
    const set = map.get(key) || new Set<string>();
    set.add(uuid);
    map.set(key, set);
  }

  private static unlink(map: Map<string, Set<string>>, key: string, uuid: string) {
    const set = key ? map.get(key) : undefined;
    if (!set) return;
    set.delete(uuid);
    if (!set.size) map.delete(key);
  }

  /** Add or refresh one leg. Only a sofia leg's own sip_call_id is indexed:
      loopback legs copy the variables of the leg that made them. */
  public static remember(uuid: string, callId: string, xcid: string, channel: string, now = Date.now()) {
    if (!uuid) return;
    const previous = this.legs.get(uuid);
    const name = String(channel || "").trim() || previous?.channel || "";
    const leg: Leg = {
      uuid,
      callId: (name.startsWith("sofia/") ? cleanId(callId) : "") || previous?.callId || "",
      xcid: cleanId(xcid) || previous?.xcid || "",
      channel: name,
      seen: now,
    };
    if (previous) {
      this.unlink(this.byCallId, previous.callId, uuid);
      this.unlink(this.byXcid, previous.xcid, uuid);
    }
    this.legs.set(uuid, leg);
    this.link(this.byCallId, leg.callId, uuid);
    this.link(this.byXcid, leg.xcid, uuid);
  }

  public static forget(uuid: string) {
    const leg = this.legs.get(uuid);
    if (!leg) return;
    this.unlink(this.byCallId, leg.callId, uuid);
    this.unlink(this.byXcid, leg.xcid, uuid);
    this.legs.delete(uuid);
  }

  /** Called for every ESL event, before anything else handles it. Cheap. */
  public static observe(event: any) {
    const type = String(event?.type || "");
    const uuid = header(event, "Unique-ID");
    if (!uuid) return;
    if (type === "CHANNEL_DESTROY") {
      this.forget(uuid);
      return;
    }
    if (!INDEXED_EVENTS.has(type)) return;
    if (header(event, "Channel-Call-State") === "HANGUP" || header(event, "Answer-State") === "hangup") return;
    this.remember(
      uuid,
      header(event, "variable_sip_call_id"),
      header(event, "variable_sip_h_X-cid") || header(event, "variable_sip_h_X-CID"),
      header(event, "Channel-Name"),
    );
  }

  /** Legs that may be `owner`'s own leg of the call named `id`, best first:
      the leg whose own Call-ID it is, then legs carrying it as X-cid; within
      each, a channel named after the owner before a browser (.invalid) leg.
      A leg that passes neither side test is never offered. */
  public static candidates(id: string, owner: string): Array<{ uuid: string; via: string }> {
    const wanted = cleanId(id);
    if (!wanted) return [];
    const out: Array<{ uuid: string; via: string }> = [];
    const seen = new Set<string>();
    const groups: Array<[string, Set<string> | undefined]> = [
      ["index:call-id", this.byCallId.get(wanted)],
      ["index:x-cid", this.byXcid.get(wanted)],
    ];
    for (const [via, uuids] of groups) {
      const legs = Array.from(uuids || [])
        .map((uuid) => this.legs.get(uuid))
        .filter((leg): leg is Leg => Boolean(leg));
      for (const leg of legs.filter((l) => isOwnersChannel(l.channel, owner))) {
        if (!seen.has(leg.uuid)) out.push({ uuid: leg.uuid, via: `${via}+owner` }), seen.add(leg.uuid);
      }
      for (const leg of legs.filter((l) => isBrowserChannel(l.channel))) {
        if (!seen.has(leg.uuid)) out.push({ uuid: leg.uuid, via: `${via}+.invalid` }), seen.add(leg.uuid);
      }
    }
    return out;
  }

  public static size() {
    return { legs: this.legs.size, callIds: this.byCallId.size, xcids: this.byXcid.size };
  }

  /** Read every live channel from the switch. Legs the switch no longer has
      are dropped unless an event refreshed them while this ran. null when the
      switch did not answer (the index is then left as it was). */
  public static async rebuild(api: Api): Promise<{ legs: number; callIds: number } | null> {
    const started = Date.now();
    const raw = String((await api("show", "channels as json")) || "");
    if (!raw.includes("row_count")) return null;
    let rows: any[] = [];
    try {
      rows = (JSON.parse(raw).rows || []) as any[];
    } catch {
      return null;
    }
    const live = new Set<string>();
    for (const row of rows.slice(0, 5000)) {
      const uuid = String(row?.uuid || "").trim();
      if (!uuid) continue;
      live.add(uuid);
      const name = String(row?.name || "").trim();
      const callId = name.startsWith("sofia/") ? await api("uuid_getvar", `${uuid} sip_call_id`) : "";
      const xcid = await api("uuid_getvar", `${uuid} sip_h_X-cid`);
      const fresh = this.legs.get(uuid);
      if (fresh && fresh.seen > started) continue; /* an event got there first */
      this.remember(uuid, callId, xcid, name, started);
    }
    for (const [uuid, leg] of Array.from(this.legs.entries())) {
      if (!live.has(uuid) && leg.seen <= started) this.forget(uuid);
    }
    this.lastRebuild = Date.now();
    return { legs: live.size, callIds: this.byCallId.size };
  }

  /** A rebuild, at most once every `gapMs`: used when a park finds nothing. */
  public static async refreshIfStale(api: Api, gapMs = 3000): Promise<boolean> {
    if (Date.now() - this.lastRebuild < gapMs) return false;
    return (await this.rebuild(api)) !== null;
  }
}
