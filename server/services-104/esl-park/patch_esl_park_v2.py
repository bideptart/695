#!/usr/bin/env python3
"""Source patch for esl-manager, on top of patch_esl_park_panel.py.

    python3 patch_esl_park_v2.py /path/to/esl-manager

What it adds to CallController.parkCall (applied once; re-running is a no-op):

  * Tenant lock. The lot is always the tenant of the leg being parked, read
    from the switch (sip_h_X-Domain, which every leg of a tenant's call
    carries), never from the request. A request naming another tenant is
    refused. socket-api still forwards the extension as the browser sent it;
    stamping that from the token needs a change in socket-api's own source.
  * Timeout and ring-back. A parked call nobody picks up returns to the person
    who parked it after PARK_TIMEOUT_SECONDS (default 120). On 2 Oct 2026 a
    caller sat in a slot for 62 s and gave up; nothing had told anybody.
  * Park facts on the parked leg (park_log, park_origin_leg, park_caller_*).
    They end up in that leg's CDR, which is what the CDR loader builds park
    events and the corrected call row from, and the Parked calls list reads
    the real caller from them: on a call the agent placed, the parked leg is
    the outbound one and carries the company's own caller ID.
  * Recording carries on. A recording running on the agent's leg ended when
    that leg did. It is now stopped there and continued on the parked leg into
    the SAME file, with the upload hook moved to the leg that outlives it.

ParkController.ts is replaced by the copy next to this script.
"""
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

V1_START = "    const lot = `park-${domain}`;\n    /* MCM_PARK_PANEL:"
V1_END = '''    setTimeout(() => {
      ESLController.api("uuid_kill", `${leg} NORMAL_CLEARING`).catch(() => undefined);
    }, 800);
  }
'''

V2_BODY = '''    /* MCM_PARK_V2 */
    const getvar = async (uuid: string, name: string): Promise<string> => {
      const value = String(await ESLController.api("uuid_getvar", `${uuid} ${name}`)).trim();
      return /^-ERR|^_undef_$/.test(value) ? "" : value;
    };
    /* Only the switch knows whose call this is. Every leg of a tenant's call
       carries sip_h_X-Domain; the lot is that tenant's and no other. What the
       request says about the tenant is never used to choose the lot, only
       checked: a request naming a different tenant is refused. */
    const legDomain = (await getvar(leg, "sip_h_X-Domain")) || String(record?.domain || "").trim();
    if (!legDomain) {
      console.warn(`Park: refused, tenant of leg ${leg} could not be read owner=${owner}`);
      return;
    }
    if (String(data?.domain || "").trim() && String(data.domain).trim() !== legDomain) {
      console.warn(`Park: refused, leg ${leg} belongs to ${legDomain}, not ${data.domain} owner=${owner}`);
      return;
    }
    const partner = (await getvar(leg, "signal_bond")) || (await getvar(leg, "bridge_uuid"));
    if (!partner) {
      console.warn(`Park: refused, leg ${leg} has nobody bridged to it owner=${owner}`);
      return;
    }
    const lot = `park-${legDomain}`;
    /* The slots in use, read from the switch right before parking. null means
       the switch did not answer. */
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

    /* Who is being parked. On a call the agent placed, the agent's leg is the
       switch's "inbound" one and its destination is the customer; otherwise
       the customer is the caller on the other leg. */
    const safe = (value: string) => String(value || "").replace(/[;,'"\\\\\\n\\r]/g, " ").trim().slice(0, 64);
    const agentPlacedIt = (await getvar(leg, "direction")) === "inbound";
    const callerNumber = safe(
      agentPlacedIt ? await getvar(leg, "destination_number") : await getvar(partner, "caller_id_number"),
    );
    const callerName = safe(
      agentPlacedIt ? await getvar(leg, "callee_id_name") : await getvar(partner, "caller_id_name"),
    );
    const now = Math.floor(Date.now() / 1000);
    const timeout = Math.min(900, Math.max(30, Number(process.env.PARK_TIMEOUT_SECONDS) || 120));
    const earlier = await getvar(partner, "park_log");
    const origin = (await getvar(partner, "park_origin_leg")) || leg;
    const facts = [
      `park_origin_leg=${origin}`,
      `park_log=${earlier ? `${earlier}|` : ""}${now}:${slot || "auto"}:${safe(owner) || "unknown"}`,
      `park_parked_by=${safe(owner)}`,
      `park_caller_number=${callerNumber}`,
      `park_caller_name=${callerName}`,
      /* Nobody picked it up: ring the person who parked it. */
      `valet_parking_timeout=${timeout}`,
      `valet_parking_orbit_exten=${safe(owner)}`,
      "valet_parking_orbit_dialplan=XML",
      "valet_parking_orbit_context=extension",
    ];
    if (safe(owner)) {
      await ESLController.api("uuid_setvar_multi", `${partner} ${facts.join(";")}`);
    } else {
      await ESLController.api("uuid_setvar_multi", `${partner} ${facts.slice(0, 5).join(";")}`);
    }

    /* A recording on the agent's leg stops when that leg ends. Close it there
       and carry on into the same file from the leg that stays. */
    const recording = `/opt/call-recordings/tmp/${leg}.wav`;
    let recordingMoved = false;
    try {
      if (require("fs").existsSync(recording)) {
        const hook = await getvar(leg, "api_hangup_hook");
        await ESLController.api("uuid_record", `${leg} stop ${recording}`);
        await ESLController.api("uuid_setvar", `${leg} api_hangup_hook`);
        await ESLController.api(
          "uuid_setvar_multi",
          `${partner} RECORD_APPEND=true${hook && !/[;]/.test(hook) ? `;api_hangup_hook=${hook}` : ""}`,
        );
        const started = String(await ESLController.api("uuid_record", `${partner} start ${recording}`)).trim();
        recordingMoved = started.startsWith("+OK");
        console.log(`Park: recording ${recording} continues on ${partner}: ${started || "none"}`);
      }
    } catch (err) {
      console.warn("Park: could not carry the recording over", err);
    }

    const destination = slot ? `${lot} ${slot}` : `${lot} auto in 71 79`;
    /* -bleg moves the party the agent is talking to, in either call direction. */
    const reply = String(
      await ESLController.api("uuid_transfer", `${leg} -bleg 'valet_park:${destination}' inline`),
    ).trim();
    console.log(
      `Park: partner ${partner} of ${leg} -> lot=${lot} slot=${slot || "auto"} owner=${owner} ` +
        `timeout=${timeout}s recording=${recordingMoved ? "carried" : "none"} reply=${reply || "none"}`,
    );
    if (!reply.startsWith("+OK")) return;
    /* The customer is in the lot; the agent's own leg has nobody on it now. */
    setTimeout(() => {
      ESLController.api("uuid_kill", `${leg} NORMAL_CLEARING`).catch(() => undefined);
    }, 800);
  }
'''


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    controllers = Path(sys.argv[1]) / "src" / "controllers"
    call = controllers / "CallController.ts"
    if not call.is_file():
        raise SystemExit(f"not an esl-manager source tree: {call} is missing")

    target = controllers / "ParkController.ts"
    source = HERE / "ParkController.ts"
    if target.is_file() and target.read_text() == source.read_text():
        print("ParkController.ts: already applied")
    else:
        shutil.copyfile(source, target)
        print("ParkController.ts: applied")

    text = call.read_text()
    if "MCM_PARK_V2" in text:
        print("CallController.parkCall v2: already applied")
        return
    start = text.find(V1_START)
    end = text.find(V1_END, start)
    if start < 0 or end < 0 or text.count(V1_START) != 1:
        raise SystemExit("CallController.ts: the panel patch (patch_esl_park_panel.py) is not in place; apply it first")
    call.write_text(text[:start] + V2_BODY + text[end + len(V1_END):])
    print("CallController.parkCall v2: applied")


if __name__ == "__main__":
    main()
