"use strict";
/**
 * Supervisor call monitoring: listen / whisper / barge / takeover.
 *
 * Before this file existed the Monitoring screens dialled "*87<uuid>" from the
 * browser softphone. The router has no *8x branch, so the digits fell through
 * to the outbound path and were bridged to the carrier as a phone number.
 * Nothing on the switch ever ran `eavesdrop`.
 *
 * The mechanism now:
 *   1. resolve the AGENT's live channel uuid (from the uuid the screen already
 *      knows, or by extension from `show channels`);
 *   2. prove that channel belongs to the supervisor's own tenant (fail closed);
 *   3. originate a leg to the SUPERVISOR's own phone and, once they answer,
 *      run `eavesdrop <agent uuid>` on it with the mode fixed by channel
 *      variables (DTMF mode-switching is turned off so the button the
 *      supervisor pressed is the mode they get), or `intercept -bleg` for a
 *      takeover.
 *
 * Everything here is deliberately self-contained: the only import is the ESL
 * connection. Pure helpers are exported so they can be unit-tested with a
 * stubbed channel list and no switch.
 */
import { ESLController, fsServer } from "./ESLController";

export type MonitorMode = "listen" | "whisper" | "barge" | "takeover";

export const MONITOR_MODES: MonitorMode[] = ["listen", "whisper", "barge", "takeover"];

/** Star codes the website already uses (src/lib/monitoring-actions.ts). */
export const MONITOR_STAR_CODES: Record<string, MonitorMode> = {
  "*87": "listen",
  "*86": "whisper",
  "*88": "barge",
  "*89": "takeover",
};

const MODE_ALIASES: Record<string, MonitorMode> = {
  listen: "listen",
  monitor: "listen",
  spy: "listen",
  whisper: "whisper",
  coach: "whisper",
  barge: "barge",
  join: "barge",
  takeover: "takeover",
  intercept: "takeover",
  steal: "takeover",
};

/**
 * Channel variables set on the supervisor's leg for each mode. The eavesdrop
 * application reads them at start-up (switch_ivr_eavesdrop_session):
 *   eavesdrop_enable_dtmf   false -> keypad cannot change the mode
 *   eavesdrop_whisper_aleg  true  -> supervisor is heard by the eavesdropped
 *                                    channel (the agent)
 *   eavesdrop_whisper_bleg  true  -> supervisor is heard by that channel's
 *                                    bridged partner (the customer)
 * Takeover does not use eavesdrop at all (see buildMonitorOriginate).
 */
export const MONITOR_MODE_VARS: Record<MonitorMode, Record<string, string>> = {
  listen: {
    eavesdrop_enable_dtmf: "false",
    eavesdrop_whisper_aleg: "false",
    eavesdrop_whisper_bleg: "false",
  },
  whisper: {
    eavesdrop_enable_dtmf: "false",
    eavesdrop_whisper_aleg: "true",
    eavesdrop_whisper_bleg: "false",
  },
  barge: {
    eavesdrop_enable_dtmf: "false",
    eavesdrop_whisper_aleg: "true",
    eavesdrop_whisper_bleg: "true",
  },
  takeover: {},
};

const MODE_CALLER_NAME: Record<MonitorMode, string> = {
  listen: "Listen",
  whisper: "Whisper",
  barge: "Barge",
  takeover: "Takeover",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT_RE = /^\d{3,6}$/;
const DOMAIN_RE = /^[a-z0-9][a-z0-9.-]{0,253}$/i;
const ENDPOINT_RE = /^user\/\d{3,6}(_web|_mobile|_p\d{1,3})?@[a-z0-9][a-z0-9.-]{0,253}$/i;

export const normalizeDomain = (value: unknown): string =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .split(";")[0]
    .split(":")[0]
    .trim();

/** "1000_web" / "1000_p2" / "sip:1000@x" -> "1000" */
export const normalizeExtension = (value: unknown): string =>
  String(value ?? "")
    .trim()
    .replace(/^sip:/i, "")
    .split("@")[0]
    .replace(/_(web|mobile|pstn|hw|p\d{1,3})$/i, "");

export const resolveMonitorMode = (value: unknown): MonitorMode | null => {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return null;
  if (MONITOR_STAR_CODES[raw]) return MONITOR_STAR_CODES[raw];
  // "*87<uuid>" as dialled by the old screens
  const star = raw.slice(0, 3);
  if (raw.startsWith("*") && MONITOR_STAR_CODES[star]) return MONITOR_STAR_CODES[star];
  return MODE_ALIASES[raw] || null;
};

export interface LiveChannel {
  uuid: string;
  call_uuid: string;
  name: string;
  direction: string;
  state: string;
  callstate: string;
  context: string;
  cid_num: string;
  dest: string;
  accountcode: string;
  /** tenant domain taken from the channel name ("...@<domain>[:port]") */
  domain: string;
  /** bare extension from the channel name, "" for carrier legs */
  extension: string;
}

/** Domain part of "sofia/internal/1000_p1@1785851118409.mycountrymobile.com:5061". */
export const channelDomain = (channelName: unknown): string => {
  const name = String(channelName ?? "");
  const at = name.lastIndexOf("@");
  if (at < 0) return "";
  return normalizeDomain(name.slice(at + 1));
};

/** Extension part of a sofia channel name, "" if it is not a registered user. */
export const channelExtension = (channelName: unknown): string => {
  const name = String(channelName ?? "");
  if (!name.includes("/") || !name.includes("@")) return "";
  const user = (name.split("/").pop() || "").split("@")[0];
  const ext = normalizeExtension(user);
  return EXT_RE.test(ext) ? ext : "";
};

/** Parse the body of `show channels as json`. Never throws. */
export const parseShowChannels = (body: unknown): LiveChannel[] => {
  const text = String(body ?? "").trim();
  if (!text || text.startsWith("-ERR")) return [];
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return [];
  }
  const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
  return rows
    .filter((row: any) => row && typeof row === "object" && row.uuid)
    .map((row: any) => {
      const name = String(row.name || "");
      return {
        uuid: String(row.uuid || ""),
        call_uuid: String(row.call_uuid || ""),
        name,
        direction: String(row.direction || ""),
        state: String(row.state || ""),
        callstate: String(row.callstate || ""),
        context: String(row.context || ""),
        cid_num: String(row.cid_num || ""),
        dest: String(row.dest || ""),
        accountcode: String(row.accountcode || ""),
        domain: channelDomain(name),
        extension: channelExtension(name),
      };
    });
};

export interface MonitorTargetLookup {
  uuid?: string;
  extension?: string;
  domain: string;
}

/**
 * Pick the agent's channel. By uuid when the screen already has one; otherwise
 * the extension's answered channel in this domain (a bridged one first). Only
 * channels whose name carries the requested domain are ever considered, so a
 * uuid from another tenant is "not found", never "found elsewhere".
 */
export const findAgentChannel = (
  channels: LiveChannel[],
  lookup: MonitorTargetLookup,
): LiveChannel | null => {
  const domain = normalizeDomain(lookup.domain);
  if (!domain) return null;
  const list = Array.isArray(channels) ? channels : [];

  if (lookup.uuid) {
    const uuid = String(lookup.uuid).trim().toLowerCase();
    const hit = list.find((c) => c.uuid.toLowerCase() === uuid);
    if (!hit) return null;
    if (hit.extension && hit.domain === domain) return hit;
    // A leg the switch PLACED to a phone is named by the phone's address
    // (…/4061_p1@134.119.214.215), not the tenant; it belongs to the tenant
    // when its partner on the same call does. monitorCall still proves the
    // tenant on the channel itself (sip_h_X-Domain) before acting.
    if (hit.extension && hit.call_uuid && list.some((c) => c.uuid !== hit.uuid && c.call_uuid === hit.call_uuid && c.domain === domain)) {
      return hit;
    }
    // A carrier leg (no extension in its name, e.g. ...@38.147.130.91) is only
    // accepted through its partner on the same call, and it is the PARTNER
    // (the agent's leg) that is returned: eavesdropping the agent's leg is what
    // makes "whisper" reach the agent and not the customer.
    if (!hit.extension && hit.call_uuid) {
      const partner = list.find(
        (c) => c.uuid !== hit.uuid && c.call_uuid === hit.call_uuid && c.extension && c.domain === domain,
      );
      return partner || null;
    }
    return null;
  }

  const ext = normalizeExtension(lookup.extension);
  if (!EXT_RE.test(ext)) return null;
  const mine = list.filter((c) => c.domain === domain && c.extension === ext);
  if (mine.length === 0) return null;
  const rank = (c: LiveChannel) => {
    const cs = c.callstate.toUpperCase();
    const st = c.state.toUpperCase();
    if (cs === "ACTIVE" && st.includes("EXECUTE")) return 0;
    if (cs === "ACTIVE") return 1;
    if (cs === "HELD" || cs === "UNHELD") return 2;
    return 9;
  };
  return mine.slice().sort((a, b) => rank(a) - rank(b))[0];
};

export interface MonitorOriginateInput {
  mode: MonitorMode;
  supervisorExtension: string;
  domain: string;
  targetUuid: string;
  /** shown on the supervisor's phone as the caller number */
  targetExtension?: string;
  /** override for the supervisor's device, e.g. "user/1000_p1@<domain>" */
  endpoint?: string;
  fsServer?: string;
}

export const buildMonitorEndpoint = (supervisorExtension: string, domain: string, override?: string) => {
  const candidate = String(override || "").trim();
  if (candidate) {
    if (!ENDPOINT_RE.test(candidate) || channelDomain(candidate) !== normalizeDomain(domain)) {
      throw new Error("endpoint must be user/<ext>[_web|_pN]@<your domain>");
    }
    return candidate;
  }
  return `user/${supervisorExtension}_web@${domain}`;
};

/**
 * The ESL command that rings the supervisor and, on answer, attaches them to
 * the agent's channel. Inline "&app(args)" runs on the originated leg only
 * after it is answered, which is exactly the ordering eavesdrop needs.
 */
export const buildMonitorOriginate = (input: MonitorOriginateInput) => {
  const mode = resolveMonitorMode(input.mode);
  if (!mode) throw new Error("unknown mode");
  const supervisor = normalizeExtension(input.supervisorExtension);
  if (!EXT_RE.test(supervisor)) throw new Error("supervisor extension is required");
  const domain = normalizeDomain(input.domain);
  if (!DOMAIN_RE.test(domain)) throw new Error("domain is required");
  const target = String(input.targetUuid || "").trim().toLowerCase();
  if (!UUID_RE.test(target)) throw new Error("target uuid is required");
  const endpoint = buildMonitorEndpoint(supervisor, domain, input.endpoint);
  const callerNumber = normalizeExtension(input.targetExtension) || "monitor";

  const vars: Record<string, string> = {
    origination_caller_id_name: MODE_CALLER_NAME[mode],
    origination_caller_id_number: callerNumber,
    "sip_h_X-Domain": domain,
    "sip_h_X-Monitor": mode,
    "sip_h_X-MonitorTarget": target,
    monitor_mode: mode,
    monitor_target_uuid: target,
    monitor_supervisor: supervisor,
    ignore_early_media: "true",
    originate_timeout: "30",
    hangup_after_bridge: "true",
    ...MONITOR_MODE_VARS[mode],
  };
  const varBlock = Object.keys(vars)
    .map((k) => `${k}=${vars[k]}`)
    .join(",");

  // takeover: bridge the supervisor to the agent's PARTNER (-bleg) and drop the
  // agent (PICKED_OFF). Plain `intercept <agent>` would do the opposite.
  const app = mode === "takeover" ? `&intercept(-bleg ${target})` : `&eavesdrop(${target})`;

  return {
    command: "originate",
    arg: `{${varBlock}}${endpoint} ${app}`,
    fsServer: input.fsServer || fsServer,
    mode,
    endpoint,
    target,
  };
};

const varValue = (raw: string): string => {
  const v = String(raw ?? "").trim();
  if (!v || v === "_undef_" || v.startsWith("-ERR")) return "";
  return v;
};

export interface MonitorRequest {
  mode?: string;
  code?: string;
  action?: string;
  domain?: string;
  supervisor_extension?: string;
  extension?: string;
  target_uuid?: string;
  call_uuid?: string;
  uuid?: string;
  agent_extension?: string;
  /** console Take: refuse unless the target channel is on hold */
  require_held?: boolean;
  target_extension?: string;
  endpoint?: string;
  requested_by?: string;
  fsServer?: string;
}

export interface MonitorResult {
  ok: boolean;
  error?: string;
  mode?: MonitorMode;
  target_uuid?: string;
  target_extension?: string;
  supervisor_extension?: string;
  domain?: string;
  endpoint?: string;
  command?: string;
}

/** Minimal switch surface so the whole flow can be tested with a stub. */
export interface MonitorSwitch {
  api: (command: string, arg?: string, targetFsServer?: string) => Promise<string>;
  event: (event: { command: string; arg: string; fsServer?: string }, cb?: (r: any) => void) => Promise<void>;
}

export class MonitorController {
  public static async monitorCall(
    data: MonitorRequest,
    sw: MonitorSwitch = ESLController as unknown as MonitorSwitch,
  ): Promise<MonitorResult> {
    const mode = resolveMonitorMode(data?.mode || data?.code || data?.action);
    if (!mode) return { ok: false, error: "mode must be listen, whisper, barge or takeover" };

    const domain = normalizeDomain(data?.domain);
    if (!DOMAIN_RE.test(domain)) return { ok: false, error: "domain is required" };

    const supervisor = normalizeExtension(data?.supervisor_extension || data?.extension);
    if (!EXT_RE.test(supervisor)) return { ok: false, error: "supervisor extension is required" };

    const requestedUuid = String(data?.target_uuid || data?.call_uuid || data?.uuid || "").trim();
    const requestedExt = normalizeExtension(data?.agent_extension || data?.target_extension);
    if (requestedUuid && !UUID_RE.test(requestedUuid)) return { ok: false, error: "target uuid is malformed" };
    if (!requestedUuid && !EXT_RE.test(requestedExt)) {
      return { ok: false, error: "target uuid or agent extension is required" };
    }

    const targetFs = data?.fsServer || fsServer;
    const channels = parseShowChannels(await sw.api("show channels as json", "", targetFs));
    if (channels.length === 0) return { ok: false, error: "no live calls on the switch" };

    const target = findAgentChannel(channels, {
      uuid: requestedUuid || undefined,
      extension: requestedUuid ? undefined : requestedExt,
      domain,
    });
    if (!target) return { ok: false, error: "target call not found in your company" };

    // Second, independent tenant proof from the channel itself. The router
    // stamps sip_h_X-Domain on every leg it routes; a leg without it must at
    // least carry the domain in its name. Anything else is refused.
    const xDomain = normalizeDomain(
      varValue(await sw.api("uuid_getvar", `${target.uuid} sip_h_X-Domain`, targetFs)),
    );
    const provenDomain = xDomain || target.domain;
    if (!provenDomain || provenDomain !== domain) {
      console.warn(
        `Monitor refused: tenant mismatch requested=${domain} channel=${provenDomain || "unknown"} uuid=${target.uuid}`,
      );
      return { ok: false, error: "target call not found in your company" };
    }

    const targetExtension = target.extension || normalizeExtension(target.cid_num);
    if (targetExtension && targetExtension === supervisor) {
      return { ok: false, error: "you cannot monitor your own call" };
    }
    /* The console's "Take" on a held call: only a call that is actually on hold
       may be taken this way, so a colleague can never grab a live conversation. */
    if (data?.require_held && String(target.callstate || "").toUpperCase() !== "HELD") {
      return { ok: false, error: "that call is not on hold" };
    }

    let originate;
    try {
      originate = buildMonitorOriginate({
        mode,
        supervisorExtension: supervisor,
        domain,
        targetUuid: target.uuid,
        targetExtension,
        endpoint: data?.endpoint,
        fsServer: targetFs,
      });
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }

    console.log(
      `Monitor ${mode}: supervisor=${supervisor} target=${target.uuid} (${targetExtension || target.name}) domain=${domain} by=${data?.requested_by || "?"}`,
    );
    await sw.event({ command: originate.command, arg: originate.arg, fsServer: originate.fsServer }, (result) => {
      const body = typeof result?.getBody === "function" ? result.getBody() : result?.body || result;
      console.log(`Monitor ${mode} originate result target=${target.uuid}:`, body);
    });

    return {
      ok: true,
      mode,
      target_uuid: target.uuid,
      target_extension: targetExtension,
      supervisor_extension: supervisor,
      domain,
      endpoint: originate.endpoint,
      command: `${originate.command} ${originate.arg}`,
    };
  }
}

/* ------------------------------------------------------------------------ */
/* Live snapshot helpers (shared with the bundle patch)                      */
/* ------------------------------------------------------------------------ */

export interface SnapshotFilter {
  domain?: string;
  /** uuids currently on the switch; when given, rows not on the switch are dropped */
  liveUuids?: Set<string> | string[] | null;
}

/**
 * Keep only the tracked rows that belong to `domain` and (when the switch's
 * channel list is available) are still alive. Dedupes by call_uuid.
 */
export const filterSnapshotRows = (rows: any[], filter: SnapshotFilter = {}): any[] => {
  const domain = normalizeDomain(filter.domain);
  const live =
    filter.liveUuids instanceof Set
      ? filter.liveUuids
      : Array.isArray(filter.liveUuids)
        ? new Set(filter.liveUuids.map((u) => String(u).toLowerCase()))
        : null;
  const seen = new Set<string>();
  const out: any[] = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== "object") continue;
    const callUuid = String(row.call_uuid || "").toLowerCase();
    if (!callUuid || seen.has(callUuid)) continue;
    if (domain && normalizeDomain(row.domain) !== domain) continue;
    if (live && live.size > 0) {
      const legs = [callUuid, String(row.b_leg_uuid || "").toLowerCase(), String(row.other_leg_uuid || "").toLowerCase()];
      if (!legs.some((u) => u && live.has(u))) continue;
    }
    seen.add(callUuid);
    out.push(row);
  }
  return out;
};

/** Status word the Monitoring screens filter on (live-call-helpers.ts). */
export const snapshotStatus = (tracked: { on_hold?: boolean; answered_time?: string } | undefined): string => {
  if (!tracked) return "connecting";
  if (tracked.on_hold) return "on_hold";
  return tracked.answered_time ? "answered" : "connecting";
};
