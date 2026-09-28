/**
 * Parked calls, so the console can SHOW the lot instead of asking people to
 * remember a slot number.
 *
 * The switch (mod_valet_parking) keeps one lot per tenant, named
 * `park-<domain>`; the router parks with `valet_park park-<domain> auto in 71 79`
 * and a colleague picks up with `*<slot>` (the slots are 71-79, so *71). `valet_info <lot>` reports the lot
 * as XML:
 *
 *   <lots>
 *     <lot name="park-1785851118409.mycountrymobile.com">
 *       <extension uuid="…">71</extension>
 *     </lot>
 *   </lots>
 *
 * (captured from production 14 Sep 2026: the slot is the tag's TEXT and the
 * uuid an attribute; a `name` attribute is also accepted in case a build ever
 * writes it that way.)
 *
 * This controller answers "what is parked for tenant X right now": it reads the
 * lot, then asks the switch who each parked leg is (caller id, how long it has
 * been sitting there). Read-only; nothing here can move or end a call. The
 * tenant comes from the caller (socket-api stamps it from the verified token),
 * and only that tenant's lot is ever read.
 *
 * Pure helpers (parseValetInfo, secondsSince) are exported for unit tests.
 */
import { ESLController, fsServer } from "./ESLController";

export interface ParkedSlot {
  slot: string;
  uuid: string;
}

export interface ParkedCall extends ParkedSlot {
  caller_number: string;
  caller_name: string;
  /** Whole seconds the call has been parked (0 when the switch did not say). */
  seconds: number;
  /** The digits a colleague dials to take it: * + slot (slots are 71-79, so *71). */
  pickup: string;
}

export interface ParkLotsResult {
  ok: boolean;
  lot: string;
  rows: ParkedCall[];
  error?: string;
}

const attr = (tag: string, name: string): string => {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? m[1] : "";
};

/** The slots of ONE lot from a `valet_info` reply. Tolerant of attribute
 *  order, self-closing or paired extension tags, and other lots in the same
 *  reply (only `lot` is read). Anything unparseable yields []. */
export function parseValetInfo(xml: string, lot: string): ParkedSlot[] {
  const text = String(xml || "");
  const lotRe = /<lot\b[^>]*>[\s\S]*?<\/lot>/g;
  let m: RegExpExecArray | null;
  while ((m = lotRe.exec(text))) {
    const open = m[0].slice(0, m[0].indexOf(">") + 1);
    if (attr(open, "name") !== lot) continue;
    const rows: ParkedSlot[] = [];
    const extRe = /<extension\b([^>]*?)(?:\/>|>([^<]*)<\/extension>)/g;
    let e: RegExpExecArray | null;
    while ((e = extRe.exec(m[0]))) {
      const open = `<extension${e[1]}>`;
      const slot = (attr(open, "name") || e[2] || "").trim();
      const uuid = attr(open, "uuid").trim();
      if (slot && uuid) rows.push({ slot, uuid });
    }
    return rows;
  }
  return [];
}

/** Seconds between a FreeSWITCH microsecond timestamp and now; 0 when unknown. */
export function secondsSince(microseconds: string | number | undefined, now = Date.now()): number {
  const us = Number(microseconds);
  if (!Number.isFinite(us) || us <= 0) return 0;
  const s = Math.floor((now - us / 1000) / 1000);
  return s > 0 ? s : 0;
}

export const lotNameFor = (domain: string): string => `park-${String(domain || "").trim()}`;

export class ParkController {
  /** Every call parked in this tenant's lot, newest last. */
  public static async parkLots(input: { domain?: string; fsServer?: string }): Promise<ParkLotsResult> {
    const domain = String(input?.domain || "").trim();
    if (!domain) return { ok: false, lot: "", rows: [], error: "tenant unknown" };
    const lot = lotNameFor(domain);
    const target = input?.fsServer || fsServer;
    let xml = "";
    try {
      xml = await ESLController.api("valet_info", lot, target);
    } catch (err: any) {
      return { ok: false, lot, rows: [], error: err?.message || "valet_info failed" };
    }
    const slots = parseValetInfo(xml, lot);
    const rows: ParkedCall[] = [];
    for (const s of slots) {
      const [number, name, created] = await Promise.all([
        ESLController.api("uuid_getvar", `${s.uuid} caller_id_number`, target),
        ESLController.api("uuid_getvar", `${s.uuid} caller_id_name`, target),
        ESLController.api("uuid_getvar", `${s.uuid} created_time`, target),
      ]);
      const clean = (v: string) => (/^-ERR|^_undef_$/.test(String(v || "").trim()) ? "" : String(v || "").trim());
      /* A colleague's own phone is identified by its login (1000_p1, 1000_web);
         people know the extension, not the login. */
      const person = (v: string) => clean(v).replace(/_(p\d+|web)$/, "");
      rows.push({
        slot: s.slot,
        uuid: s.uuid,
        caller_number: person(number),
        caller_name: person(name),
        seconds: secondsSince(clean(created)),
        pickup: `*${s.slot}`,
      });
    }
    rows.sort((a, b) => Number(a.slot) - Number(b.slot));
    return { ok: true, lot, rows };
  }
}

export default ParkController;
