/**
 * Calls on hold anywhere in the company, so a colleague can take one.
 *
 * Hold is private to the phone that holds: the caller stays on that person's
 * line and nobody else can reach them, which is why callers put on hold "by
 * habit" are invisible to the rest of the office. This feed lists every held
 * call in the tenant (who is waiting, who is holding, for how long) for the
 * console's strip; the strip's Take button then asks the monitor controller for
 * a takeover with require_held, which moves the caller to the taker and ends
 * the holder's leg — refused unless the channel really is on hold.
 *
 * On the switch the HELD callstate sits on the channel of the party that
 * pressed hold (the holder); the caller is the holder's bridge partner
 * (same call_uuid, else uuid_getvar bridge_uuid). Held duration is not a
 * channel variable, so this process remembers when it first saw each holder
 * on hold. Read-only.
 *
 * Pure helper (buildHeldRows) is exported for unit tests.
 */
import { ESLController, fsServer } from "./ESLController";
import { parseShowChannels, normalizeDomain, LiveChannel } from "./MonitorController";

export interface HeldCall {
  /** the holder's channel: what Take targets */
  holder_uuid: string;
  holder_extension: string;
  /** the waiting party */
  caller_uuid: string;
  caller_number: string;
  caller_name: string;
  seconds: number;
}

export interface HeldCallsResult {
  ok: boolean;
  rows: HeldCall[];
  error?: string;
}

const heldSince = new Map<string, number>();

/** Held rows for one tenant out of a channel list. `firstSeen` remembers when a
 *  holder was first seen on hold; entries no longer on hold are forgotten. */
export function buildHeldRows(
  channels: LiveChannel[],
  domain: string,
  now = Date.now(),
  firstSeen: Map<string, number> = heldSince,
): HeldCall[] {
  const dom = normalizeDomain(domain);
  const rows: HeldCall[] = [];
  const seen = new Set<string>();
  /* The tenant sits in the channel NAME only on legs the switch received
     (…@<tenant domain>); a leg the switch placed to a phone is named by the
     phone's address (…4061_p1@<ip>). So a held call belongs to the tenant when
     EITHER its own leg or its partner's leg carries the domain. */
  const partnerOf = (ch: LiveChannel) => channels.find((c) => c.uuid !== ch.uuid && c.call_uuid && c.call_uuid === ch.call_uuid);
  const numberOf = (c: LiveChannel | undefined): string => {
    if (!c) return "";
    if (c.extension) return c.extension;
    const n = c.direction === "inbound" ? c.cid_num : c.dest || c.cid_num;
    return String(n || "").replace(/_(p\d+|web)$/, "");
  };
  for (const ch of channels) {
    if (String(ch.callstate || "").toUpperCase() !== "HELD") continue;
    if (!dom || !ch.extension) continue; // only a person's leg can hold
    const partner = partnerOf(ch);
    if (ch.domain !== dom && (!partner || partner.domain !== dom)) continue;
    seen.add(ch.uuid);
    if (!firstSeen.has(ch.uuid)) firstSeen.set(ch.uuid, now);
    rows.push({
      holder_uuid: ch.uuid,
      holder_extension: ch.extension,
      caller_uuid: partner ? partner.uuid : "",
      caller_number: numberOf(partner),
      caller_name: "",
      seconds: Math.max(0, Math.floor((now - (firstSeen.get(ch.uuid) || now)) / 1000)),
    });
  }
  for (const key of Array.from(firstSeen.keys())) if (!seen.has(key)) firstSeen.delete(key);
  rows.sort((a, b) => b.seconds - a.seconds);
  return rows;
}

export class HeldController {
  public static async heldCalls(input: { domain?: string; fsServer?: string }): Promise<HeldCallsResult> {
    const domain = normalizeDomain(String(input?.domain || ""));
    if (!domain) return { ok: false, rows: [], error: "tenant unknown" };
    const target = input?.fsServer || fsServer;
    try {
      const channels = parseShowChannels(await ESLController.api("show channels as json", "", target));
      const rows = buildHeldRows(channels, domain);
      for (const r of rows) {
        if (!r.caller_uuid) continue;
        const name = String((await ESLController.api("uuid_getvar", `${r.caller_uuid} caller_id_name`, target)) || "").trim();
        r.caller_name = /^-ERR|^_undef_$/.test(name) ? "" : name.replace(/_(p\d+|web)$/, "");
      }
      return { ok: true, rows };
    } catch (err: any) {
      return { ok: false, rows: [], error: err?.message || "held calls failed" };
    }
  }
}

export default HeldController;
