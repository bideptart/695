#!/usr/bin/env python3
"""Source patch for esl-manager: make Call Park work from the phone console.

    python3 patch_esl_park_panel.py /path/to/esl-manager

Three changes, each applied once (re-running is a no-op):

  1. src/controllers/ParkController.ts is added. It answers "what is parked in
     this tenant's lot" from the switch's own valet_info.
  2. NatsController subscribes to `callcenter.park.lots`. socket-api has asked
     that subject for the console's Parked calls bar all along; on 695 nothing
     answered, so every request timed out, the bar stayed empty and a Park
     could never be confirmed.
  3. CallController.parkCall parks the OTHER party. It used to run valet_park
     on the agent's own leg while it was bridged; the switch log shows what
     that did: the agent heard hold music, the customer heard nothing and hung
     up. It now transfers the bridged partner into the lot, takes the slot the
     agent chose when one is named (71-79, refused when occupied, because
     valet_park on an occupied slot PICKS UP and would join two callers), and
     ends the agent's leg once the customer is parked.

Only the source is changed here. apply-esl-park.sh builds and installs it.
"""
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

NATS_IMPORT_ANCHOR = 'import { CallController } from "./CallController";\n'
NATS_IMPORT = 'import { ParkController } from "./ParkController";\n'

NATS_SUB_ANCHOR = '      const cc = nc.subscribe("cacheevents");\n'
NATS_SUB = '''      // callcenter.park.lots  {domain}  -> every call parked in that tenant's lot (read-only)
      const parkSub = nc.subscribe("callcenter.park.lots");
      (async () => {
        for await (const m of parkSub) {
          let response: any;
          try {
            const req: any = jc.decode(m.data);
            response = await ParkController.parkLots({ domain: req?.domain, fsServer: req?.fsServer });
          } catch (err) {
            response = { ok: false, lot: "", rows: [], error: err?.message || "park lots failed" };
          }
          try {
            m.respond(jc.encode({ response }));
          } catch (err) {
            console.warn("callcenter.park.lots respond failed:", err?.message || err);
          }
        }
      })();

'''

CALL_IMPORT_ANCHOR = 'import { ESLController, fsServer } from "./ESLController";\n'
CALL_IMPORT = 'import { parseValetInfo } from "./ParkController";\n'

PARK_OLD_TAIL = '''    const lot = `park-${domain}`;
    const slot = await __nextParkSlot(lot);
    console.log(`Park: valet_park on ${leg} lot=${lot} slot=${slot || "auto"} owner=${owner}`);
    ESLController.execute("valet_park", slot ? `${lot} ${slot}` : `${lot} auto in 71 79`, leg);
  }
'''

PARK_NEW_TAIL = '''    const lot = `park-${domain}`;
    /* MCM_PARK_PANEL: the slots in use, read from the switch right before
       parking. null means the switch did not answer. */
    let taken: Set<string> | null = null;
    try {
      const xml = await ESLController.api("valet_info", lot);
      if (String(xml || "").includes("<lots")) {
        taken = new Set(parseValetInfo(xml, lot).map((row) => row.slot));
      }
    } catch (err) {
      console.warn("Park: valet_info failed", err);
    }
    const wanted = String(data?.slot ?? "").replace(/\\D/g, "");
    let slot = "";
    if (wanted) {
      if (!/^7[1-9]$/.test(wanted)) {
        console.warn(`Park: refused, slot ${wanted} is not 71-79 lot=${lot} owner=${owner}`);
        return;
      }
      /* valet_park on an occupied slot picks the parked call UP: sending a
         second caller there would join two customers to each other. */
      if (!taken || taken.has(wanted)) {
        console.warn(`Park: refused, slot ${wanted} is ${taken ? "occupied" : "unverified"} lot=${lot} owner=${owner}`);
        return;
      }
      slot = wanted;
    } else if (taken) {
      for (let candidate = 71; candidate <= 79; candidate++) {
        if (!taken.has(String(candidate))) {
          slot = String(candidate);
          break;
        }
      }
      if (!slot) {
        console.warn(`Park: refused, every slot is in use lot=${lot} owner=${owner}`);
        return;
      }
    }
    const destination = slot ? `${lot} ${slot}` : `${lot} auto in 71 79`;
    /* -bleg moves the party the agent is talking to, in either call direction. */
    const reply = String(
      await ESLController.api("uuid_transfer", `${leg} -bleg 'valet_park:${destination}' inline`),
    ).trim();
    console.log(`Park: partner of ${leg} -> lot=${lot} slot=${slot || "auto"} owner=${owner} reply=${reply || "none"}`);
    if (!reply.startsWith("+OK")) return;
    /* The customer is in the lot; the agent's own leg has nobody on it now. */
    setTimeout(() => {
      ESLController.api("uuid_kill", `${leg} NORMAL_CLEARING`).catch(() => undefined);
    }, 800);
  }
'''


def patch(path: Path, anchor: str, addition: str, marker: str, before: bool) -> str:
    text = path.read_text()
    if marker in text:
        return "already applied"
    if text.count(anchor) != 1:
        raise SystemExit(f"{path}: expected exactly one anchor, found {text.count(anchor)}: {anchor.strip()[:70]}")
    replacement = addition + anchor if before else anchor + addition
    path.write_text(text.replace(anchor, replacement))
    return "applied"


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    root = Path(sys.argv[1])
    controllers = root / "src" / "controllers"
    nats = controllers / "NatsController.ts"
    call = controllers / "CallController.ts"
    for needed in (nats, call):
        if not needed.is_file():
            raise SystemExit(f"not an esl-manager source tree: {needed} is missing")

    target = controllers / "ParkController.ts"
    source = HERE / "ParkController.ts"
    if target.is_file() and target.read_text() == source.read_text():
        print("ParkController.ts: already applied")
    else:
        shutil.copyfile(source, target)
        print("ParkController.ts: applied")

    print("NatsController import:", patch(nats, NATS_IMPORT_ANCHOR, NATS_IMPORT, NATS_IMPORT, before=False))
    print("NatsController park.lots:", patch(nats, NATS_SUB_ANCHOR, NATS_SUB, 'nc.subscribe("callcenter.park.lots")', before=True))
    print("CallController import:", patch(call, CALL_IMPORT_ANCHOR, CALL_IMPORT, CALL_IMPORT, before=False))

    text = call.read_text()
    if "MCM_PARK_PANEL" in text:
        print("CallController.parkCall: already applied")
    else:
        if text.count(PARK_OLD_TAIL) != 1:
            raise SystemExit("CallController.ts: parkCall does not look as expected; not patched")
        call.write_text(text.replace(PARK_OLD_TAIL, PARK_NEW_TAIL))
        print("CallController.parkCall: applied")


if __name__ == "__main__":
    main()
