#!/usr/bin/env python3
"""Call Park, round 4: esl-manager SOURCE patch (on top of patch_esl_baseline.py).

    python3 patch_esl_round4.py /path/to/esl-manager-copy

What it changes (spec docs/CALL-PARK-SPEC.md, sections c.2, c.3, g, h.1, h.1b, h.2):

  1. Leg index (new src/controllers/LegIndex.ts, MCM_PARK_ROUND4_LEG_INDEX).
     Every live leg's own sip_call_id -> leg, and X-cid -> legs, fed by the ESL
     events (CHANNEL_DESTROY is added to the subscription to remove legs) and
     rebuilt from `show channels as json` on start and on every ESL reconnect
     (MCM_PARK_ROUND4_RECONNECT in ESLController.ts). A call the switch placed
     to the browser (inbound DID, internal call received, queue call) can now
     be parked.
  2. Park-only resolver (MCM_PARK_ROUND4_RESOLVE): index -> bridge record with
     the side test /<ext>(_web|_hw|_pN)?@ -> .invalid -> refuse. The blind
     fallback ("either side of the bridge") is not used by Park any more.
     The shared resolver __resolveLocalLegBySipCallId is NOT changed: Merge
     (__createConferenceFromBridgedCalls) still uses it as it does today.
  3. Owner check mandatory (MCM_PARK_ROUND4_OWNER): a request without
     token_stamped, or without an owner, is refused; the leg must be the
     asker's own, judged from the leg's OWN identity (LegIndex.ownIdentity):
     the From user on a leg the phone opened, the dialled login / agent on a
     leg the switch opened towards the phone - never sip_from_user there,
     which names the caller.
  4. One suffix normaliser (MCM_PARK_ROUND4_SUFFIX): __normalizeUser strips
     _web, _hw and _pN (it stripped _web and _hw only), via stripUserSuffix.
  5. Tenant compare normalised on both sides (lower case, :port, trailing
     dot). The tenant is read from the agent's own leg: sip_h_X-Domain, then
     domain_name, then presence_id's host, then the bridge record. The lot
     name is still park-<the leg's X-Domain as written>, as today.
  6. Ring-back timers rebuilt (MCM_PARK_ROUND4_RINGBACK_REBUILD): on start and
     on every reconnect, every lot is read (valet_info), each parked leg's
     park_log / park_parked_by gives when and by whom, and the next ring-back
     is scheduled for the time that is left. A sweep repeats this every
     PARK_SWEEP_SECONDS (default 30, 0 = off) for parked calls nobody has
     scheduled - which is also how a *70 park with facts (dialplan option A)
     gets its ring-back. Idempotent: a call that has a timer, or was already
     scheduled once by this process, is left alone.

Exact anchors; refuses (exit 1) when one is missing or not unique; exit 3
with "already patched" when the marker is present. Nothing is written unless
every edit applies.
"""
import hashlib
import shutil
import sys
from pathlib import Path

MARKER = "MCM_PARK_ROUND4_RESOLVE"
HERE = Path(__file__).resolve().parent

# The head of parkCall that is replaced, from its first line up to (not
# including) the partner lookup. Pinned by hash: if anybody changed it, stop.
HEAD_START = (
    '    const owner = __normalizeUser(data?.conferenceOwner || data?.owner || "");\n'
    '    const sipCallId = String(data?.sipCallId || data?.callerSipCallId || "").trim();\n'
    '    const leg = __resolveLocalLegBySipCallId(sipCallId, owner);\n'
)
HEAD_END = '    const partner = (await getvar(leg, "signal_bond")) || (await getvar(leg, "bridge_uuid"));\n'
HEAD_SHA256 = "7168f21f8d0bc10ea7257db01adbd6c211d8dacc1fb4dee53618714c9fe3ff91"

NEW_HEAD = r'''    const owner = __normalizeUser(data?.conferenceOwner || data?.owner || "");
    const sipCallId = String(data?.sipCallId || data?.callerSipCallId || "").trim();
    /* MCM_PARK_ROUND4_OWNER (was MCM_PARK_OWNER, optional): only a request
       socket-api stamped from the login token (MCM_PARK_LOCK) is acted on. A
       message on callfsevents without it would otherwise skip the check. */
    if (!data?.token_stamped || !owner) {
      console.warn(
        `Park: refused, the request names nobody from a login (token_stamped=${data?.token_stamped ? "yes" : "no"} owner=${owner || "none"}) sipCallId=${sipCallId}`,
      );
      return;
    }
    const bridgeCalls = ((store.getState() as any).bridgeCalls || []) as any[];
    const record = bridgeCalls.find((call) =>
      [call?.sipCallId, call?.xCid, call?.callerUniqueId, call?.calledUniqueId]
        .map((value) => String(value || "").trim())
        .includes(sipCallId),
    );
    const domain = String(data?.domain || record?.domain || "").trim();
    /* MCM_PARK_ROUND4_RESOLVE: index -> side test -> .invalid -> refuse. */
    const candidates = await __parkLegCandidates(sipCallId, owner, record);
    if (!candidates.length || !domain) {
      console.warn(`Park: cannot resolve leg or domain sipCallId=${sipCallId} leg=none domain=${domain || "none"}`);
      return;
    }
    /* MCM_PARK_V2 */
    const getvar = async (uuid: string, name: string): Promise<string> => {
      const value = String(await ESLController.api("uuid_getvar", `${uuid} ${name}`)).trim();
      return /^-ERR|^_undef_$/.test(value) ? "" : value;
    };
    /* The leg must be the asker's own, judged from the leg's OWN identity. */
    let leg = "";
    let via = "";
    const rejected: string[] = [];
    for (const candidate of candidates) {
      const identity = ownIdentity({
        direction: await getvar(candidate.uuid, "direction"),
        channel_name: await getvar(candidate.uuid, "channel_name"),
        sip_from_user: await getvar(candidate.uuid, "sip_from_user"),
        dialed_user: await getvar(candidate.uuid, "dialed_user"),
        presence_id: await getvar(candidate.uuid, "presence_id"),
        cc_agent: await getvar(candidate.uuid, "cc_agent"),
        agent_extension: await getvar(candidate.uuid, "agent_extension"),
      });
      if (identity.user && identity.user === owner) {
        leg = candidate.uuid;
        via = `${candidate.via}, owner by ${identity.from}`;
        break;
      }
      rejected.push(`${candidate.uuid}=${identity.user || "nobody known"}(${identity.from})`);
    }
    if (!leg) {
      console.warn(`Park: refused, no leg of ${sipCallId} is ${owner}'s own: ${rejected.join(" ")}`);
      return;
    }
    /* Only the switch knows whose call this is. The lot is the tenant of the
       agent's OWN leg and no other; what the request says about the tenant is
       only checked, normalised on both sides (case, :port, trailing dot). */
    const legDomain =
      (await getvar(leg, "sip_h_X-Domain")) ||
      (await getvar(leg, "domain_name")) ||
      hostPart(await getvar(leg, "presence_id")) ||
      String(record?.domain || "").trim();
    if (!legDomain) {
      console.warn(`Park: refused, tenant of leg ${leg} could not be read owner=${owner}`);
      return;
    }
    if (String(data?.domain || "").trim() && normalizeDomain(data.domain) !== normalizeDomain(legDomain)) {
      console.warn(`Park: refused, leg ${leg} belongs to ${legDomain}, not ${data.domain} owner=${owner}`);
      return;
    }
    console.log(`Park: leg ${leg} is ${owner}'s own (${via})`);
'''

HELPERS = r'''/* MCM_PARK_ROUND4_RESOLVE: the legs that may be the asker's own leg of the
   call the browser names, best first. 1. the leg index (the leg whose own
   Call-ID it is, then legs carrying it as X-cid), rebuilt from the switch
   once if it knows nothing; 2. the bridge record, but only a side whose
   channel is named after the asker (/<ext>(_web|_hw|_pN)?@) or 3. is a
   browser leg (.invalid). Nothing else: no "either side will do". The
   caller still checks each one is the asker's own before using it. */
async function __parkLegCandidates(
  sipCallId: string,
  owner: string,
  record: any,
): Promise<Array<{ uuid: string; via: string }>> {
  const wanted = String(sipCallId || "").trim();
  if (!wanted) return [];
  const api = (command: string, arg = "") => ESLController.api(command, arg);
  let found = LegIndex.candidates(wanted, owner);
  if (!found.length && (await LegIndex.refreshIfStale(api))) {
    found = LegIndex.candidates(wanted, owner);
  }
  const out = [...found];
  const sides: Array<[string, string]> = record
    ? [
        [String(record.callerUniqueId || ""), String(record.callerchannelName || "")],
        [String(record.calledUniqueId || ""), String(record.calledchannelName || "")],
      ]
    : [];
  for (const [uuid, channel] of sides) {
    if (uuid && isOwnersChannel(channel, owner)) out.push({ uuid, via: "bridge+owner" });
  }
  for (const [uuid, channel] of sides) {
    if (uuid && isBrowserChannel(channel)) out.push({ uuid, via: "bridge+.invalid" });
  }
  const seen = new Set<string>();
  return out.filter((item) => (seen.has(item.uuid) ? false : (seen.add(item.uuid), true)));
}

/* MCM_PARK_ROUND4_RINGBACK_REBUILD: ring-back timers live in memory, so a
   restart of esl-manager used to drop every pending one (the caller then only
   had the switch's last resort). Read the lots back from the switch and
   schedule what is left. */
const __parkNoOwner: Set<string> = new Set();
const PARK_SWEEP_SECONDS = (() => {
  const raw = process.env.PARK_SWEEP_SECONDS;
  const value = Number(raw);
  if (raw === undefined || raw === "" || !Number.isFinite(value) || value < 0) return 30;
  return value === 0 ? 0 : Math.min(600, Math.max(10, value));
})();
let __parkSweepTimer: ReturnType<typeof setInterval> | null = null;
let __parkSweepBusy = false;

async function __rebuildParkReturns(reason: string): Promise<void> {
  if (__parkSweepBusy) return;
  __parkSweepBusy = true;
  try {
    const xml = String((await ESLController.api("valet_info")) || "");
    if (!xml.includes("<lots")) {
      if (reason === "connect") console.log("Park: ring-back timers NOT rebuilt (valet_info did not answer)");
      return;
    }
    const rows = parseValetLots(xml).filter((row) => row.lot.startsWith("park-"));
    const present = new Set(rows.map((row) => row.uuid));
    for (const uuid of Array.from(__parkReturnSeen)) if (!present.has(uuid)) __parkReturnSeen.delete(uuid);
    for (const uuid of Array.from(__parkNoOwner)) if (!present.has(uuid)) __parkNoOwner.delete(uuid);
    let scheduled = 0;
    let skipped = 0;
    const now = Math.floor(Date.now() / 1000);
    for (const row of rows) {
      if (__parkReturnTimers.has(row.uuid) || __parkReturnSeen.has(row.uuid) || __parkNoOwner.has(row.uuid)) continue;
      const get = async (name: string) => {
        const value = String(await ESLController.api("uuid_getvar", `${row.uuid} ${name}`)).trim();
        return /^-ERR|^_undef_$/.test(value) ? "" : value;
      };
      const owner = stripUserSuffix(await get("park_parked_by")).replace(/[^0-9A-Za-z]/g, "");
      const parkedAt = lastParkEpoch(await get("park_log"));
      if (!owner || !parkedAt) {
        __parkNoOwner.add(row.uuid); /* parked by feature code without facts: nobody to ring */
        skipped++;
        continue;
      }
      const plan = returnPlan(now - parkedAt, {
        timeout: PARK_TIMEOUT_SECONDS,
        retry: PARK_RETRY_SECONDS,
        ring: PARK_RING_SECONDS,
        attempts: PARK_RETURN_ATTEMPTS,
        lastResort: PARK_LAST_RESORT_SECONDS,
      });
      __parkReturnSeen.add(row.uuid);
      if (!plan) {
        skipped++;
        continue;
      }
      __scheduleParkReturn(
        {
          partner: row.uuid,
          lot: row.lot,
          owner,
          domain: row.lot.slice("park-".length),
          callerNumber: await get("park_caller_number"),
          callerName: await get("park_caller_name"),
          attempt: plan.attempt,
        },
        plan.delay,
      );
      scheduled++;
      console.log(
        `Park: ring-back for ${row.uuid} (slot ${row.slot}, ${owner}) scheduled by ${reason}: attempt ${plan.attempt} in ${plan.delay}s`,
      );
    }
    if (reason === "connect" || scheduled) {
      console.log(`Park: ring-back timers rebuilt (${reason}): ${rows.length} parked, ${scheduled} scheduled, ${skipped} skipped`);
    }
  } catch (err) {
    console.warn("Park: ring-back rebuild failed", err);
  } finally {
    __parkSweepBusy = false;
  }
}

function __startParkSweep() {
  if (__parkSweepTimer || !PARK_SWEEP_SECONDS) return;
  __parkSweepTimer = setInterval(() => {
    __rebuildParkReturns("sweep").catch(() => undefined);
  }, PARK_SWEEP_SECONDS * 1000);
}

'''

AFTER_CONNECT = r'''  /** MCM_PARK_ROUND4_RECONNECT: called by ESLController once the ESL
   *  connection is up and subscribed - at start and after every reconnect.
   *  The leg index and the ring-back timers are memory only; read both back. */
  public static async afterEslConnect() {
    const result = await LegIndex.rebuild((command: string, arg = "") => ESLController.api(command, arg));
    console.log(
      result
        ? `Park: leg index rebuilt (${result.legs} legs, ${result.callIds} call-ids)`
        : "Park: leg index NOT rebuilt (the switch did not answer show channels)",
    );
    await __rebuildParkReturns("connect");
    __startParkSweep();
  }

'''

CC_EDITS = [
    (
        "imports",
        'import { parseValetInfo } from "./ParkController";\n',
        'import { parseValetInfo, lastParkEpoch } from "./ParkController";\n'
        "import {\n  LegIndex,\n  ownIdentity,\n  normalizeDomain,\n  hostPart,\n  isOwnersChannel,\n"
        "  isBrowserChannel,\n  stripUserSuffix,\n  returnPlan,\n  parseValetLots,\n"
        '} from "./LegIndex"; /* MCM_PARK_ROUND4_LEG_INDEX */\n',
    ),
    (
        "ring-back: remember who was scheduled",
        "const __parkReturnTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();\n",
        "const __parkReturnTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();\n"
        "/* MCM_PARK_ROUND4_RINGBACK_REBUILD: parked calls this process has scheduled a\n"
        "   ring-back for at least once; the sweep never schedules them again. */\n"
        "const __parkReturnSeen: Set<string> = new Set();\n",
    ),
    (
        "ring-back: mark on schedule",
        "  const existing = __parkReturnTimers.get(job.partner);\n  if (existing) clearTimeout(existing);\n",
        "  const existing = __parkReturnTimers.get(job.partner);\n  if (existing) clearTimeout(existing);\n"
        "  __parkReturnSeen.add(job.partner);\n",
    ),
    (
        "resolver + ring-back rebuild",
        "const __lastParkSlot: Map<string, number> = new Map();\n",
        HELPERS + "const __lastParkSlot: Map<string, number> = new Map();\n",
    ),
    (
        "afterEslConnect",
        "  public static async eslEvent(event) {\n",
        AFTER_CONNECT + "  public static async eslEvent(event) {\n",
    ),
    (
        "one suffix normaliser",
        'const __normalizeUser = (value?: string | null) =>\n  String(value || "")\n    .trim()\n    .replace(/_web$|_hw$/, "");\n',
        "/* MCM_PARK_ROUND4_SUFFIX: _web, _hw and _pN, in one place (LegIndex). */\n"
        "const __normalizeUser = (value?: string | null) => stripUserSuffix(value);\n",
    ),
]

ESL_EDITS = [
    (
        "import",
        'import { CallController } from "./CallController";\n',
        'import { CallController } from "./CallController";\n'
        'import { LegIndex } from "./LegIndex"; /* MCM_PARK_ROUND4_LEG_INDEX */\n',
    ),
    (
        "subscribe CHANNEL_DESTROY",
        '        "CHANNEL_HANGUP",\n        "CHANNEL_ANSWER",\n',
        '        "CHANNEL_HANGUP",\n'
        '        "CHANNEL_DESTROY", // MCM_PARK_ROUND4_LEG_INDEX: a leg leaves the index\n'
        '        "CHANNEL_ANSWER",\n',
    ),
    (
        "after connect",
        '      esl.subscribe(events, () => {\n        console.log("Subscribed to events:", events.join(", "));\n      });\n',
        '      esl.subscribe(events, () => {\n        console.log("Subscribed to events:", events.join(", "));\n'
        "        /* MCM_PARK_ROUND4_RECONNECT: on start and after every reconnect, read\n"
        "           the live legs and the parked calls back from the switch. */\n"
        "        setTimeout(() => {\n"
        '          CallController.afterEslConnect().catch((err) => console.warn("Park: after-connect rebuild failed", err));\n'
        "        }, 500);\n"
        "      });\n",
    ),
    (
        "observe every event",
        "    if (!event) return; // Skip if event is undefined\n",
        "    if (!event) return; // Skip if event is undefined\n"
        "    try {\n      LegIndex.observe(event); // MCM_PARK_ROUND4_LEG_INDEX\n    } catch (err) {\n"
        '      console.warn("Park: leg index update failed", err);\n    }\n',
    ),
]


def apply(text, edits, name):
    for label, old, new in edits:
        count = text.count(old)
        if count != 1:
            raise SystemExit(f"round4: {name}: anchor '{label}' found {count} times (expected 1) - nothing written")
        text = text.replace(old, new)
    return text


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    root = Path(sys.argv[1])
    cc_path = root / "src/controllers/CallController.ts"
    esl_path = root / "src/controllers/ESLController.ts"
    cc = cc_path.read_text()
    esl = esl_path.read_text()
    if MARKER in cc:
        print("round4: already patched - nothing changed")
        sys.exit(3)
    if "MCM_PARK_ROUND4_BASELINE" not in cc:
        raise SystemExit("round4: run patch_esl_baseline.py first - nothing written")
    if "MCM_PARK_RETURN" not in cc or "MCM_PARK_V2" not in cc:
        raise SystemExit("round4: park rounds 2 and 3 are not in this source - nothing written")

    start = cc.find(HEAD_START)
    end = cc.find(HEAD_END)
    if start < 0 or end < 0 or cc.count(HEAD_START) != 1 or cc.count(HEAD_END) != 1 or end < start:
        raise SystemExit("round4: parkCall head anchors not found exactly once - nothing written")
    digest = hashlib.sha256(cc[start:end].encode()).hexdigest()
    if digest != HEAD_SHA256:
        raise SystemExit(f"round4: parkCall head is not the expected version ({digest[:12]}) - nothing written")
    cc = cc[:start] + NEW_HEAD + cc[end:]
    cc = apply(cc, CC_EDITS, "CallController.ts")
    esl = apply(esl, ESL_EDITS, "ESLController.ts")

    leg_index = root / "src/controllers/LegIndex.ts"
    if leg_index.exists():
        raise SystemExit("round4: src/controllers/LegIndex.ts already exists - nothing written")
    shutil.copyfile(HERE / "LegIndex.ts", leg_index)
    cc_path.write_text(cc)
    esl_path.write_text(esl)
    print(f"  round4: CallController.ts ({len(CC_EDITS) + 1} edits), ESLController.ts ({len(ESL_EDITS)} edits), LegIndex.ts added")


if __name__ == "__main__":
    main()
