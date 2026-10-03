#!/usr/bin/env python3
"""Source patch for esl-manager, on top of patch_esl_park_v2.py: a parked call
that times out is RUNG BACK to the person who parked it, and stays parked when
they do not answer.

    python3 patch_esl_park_v3.py /path/to/esl-manager

Until now the switch's own valet timeout transferred the caller to the parker's
extension. On 2 Oct 2026 at 13:05 the parker's phone was not registered, the
transfer failed straight away, and the caller was sent to voicemail - out of
the lot, where nobody else could see or pick them up.

Now the call manager handles the return itself:

  * at the timeout (PARK_TIMEOUT_SECONDS, default 120) it checks the caller is
    still in the lot, then rings the parker's registered phones with the
    caller's name and number showing ("Parked: ...");
  * if the parker answers, the two are bridged;
  * if the parker does not answer, or no phone of theirs is registered, the
    caller simply stays in the slot - still on every Call Park board, still
    available to anyone - and the parker is rung again after
    PARK_RETRY_SECONDS (default 60);
  * after PARK_RETURN_ATTEMPTS (default 4) the switch's own timeout takes over
    as a last resort and the caller reaches the parker's voicemail.

The switch's valet timeout is kept as that last resort, set long enough to
cover every attempt, so a caller can never be left in a slot forever even if
the call manager restarts mid-park.

It also adds MCM_PARK_OWNER: once socket-api stamps the asker's extension
from the token (patch_socket_src_park_lock.py), the leg being parked must be
that person's own.

Applied once; re-running is a no-op.
"""
import sys
from pathlib import Path

MARKER = "MCM_PARK_RETURN"

HELPERS_ANCHOR = "const __lastParkSlot: Map<string, number> = new Map();\n"
HELPERS = r'''/* MCM_PARK_RETURN: ring the parker back when a parked call times out, and
   leave the caller in the lot when they do not answer. */
const __parkReturnTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
const __parkNumber = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
const PARK_TIMEOUT_SECONDS = Math.min(900, Math.max(30, __parkNumber("PARK_TIMEOUT_SECONDS", 120)));
const PARK_RETRY_SECONDS = Math.min(600, Math.max(20, __parkNumber("PARK_RETRY_SECONDS", 60)));
const PARK_RETURN_ATTEMPTS = Math.min(10, Math.max(1, Math.floor(__parkNumber("PARK_RETURN_ATTEMPTS", 4))));
const PARK_RING_SECONDS = 25;
/* The switch's own timeout: only reached when every ring-back went unanswered. */
const PARK_LAST_RESORT_SECONDS =
  PARK_TIMEOUT_SECONDS + (PARK_RETURN_ATTEMPTS - 1) * PARK_RETRY_SECONDS + PARK_RETURN_ATTEMPTS * PARK_RING_SECONDS + 30;

interface ParkReturn {
  partner: string;
  lot: string;
  owner: string;
  domain: string;
  callerNumber: string;
  callerName: string;
  attempt: number;
}

/** The parker's phones that are registered right now: 1000_web, 1000_p1 ... */
async function __parkerDevices(owner: string, domain: string): Promise<string[]> {
  try {
    const raw = await ESLController.api("show", "registrations as json");
    const rows = (JSON.parse(String(raw || "{}")).rows || []) as any[];
    const own = new RegExp(`^${owner.replace(/[^0-9A-Za-z]/g, "")}(_web|_hw|_p\\d+)?$`);
    return Array.from(
      new Set(
        rows
          .filter((row) => String(row?.realm || "") === domain && own.test(String(row?.reg_user || "")))
          .map((row) => String(row.reg_user)),
      ),
    );
  } catch (err) {
    console.warn("Park: could not read registrations", err);
    return [];
  }
}

async function __stillParked(partner: string, lot: string): Promise<boolean | null> {
  try {
    const xml = await ESLController.api("valet_info", lot);
    if (!String(xml || "").includes("<lots")) return null;
    return parseValetInfo(xml, lot).some((row) => row.uuid === partner);
  } catch {
    return null;
  }
}

function __scheduleParkReturn(job: ParkReturn, seconds: number) {
  const existing = __parkReturnTimers.get(job.partner);
  if (existing) clearTimeout(existing);
  __parkReturnTimers.set(
    job.partner,
    setTimeout(() => {
      __parkReturnTimers.delete(job.partner);
      __returnParkedCall(job).catch((err) => console.warn("Park: ring-back failed", err));
    }, seconds * 1000),
  );
}

async function __returnParkedCall(job: ParkReturn): Promise<void> {
  const parked = await __stillParked(job.partner, job.lot);
  if (parked === false) return; // picked up, or the caller hung up
  if (job.attempt > PARK_RETURN_ATTEMPTS) {
    console.log(`Park: ${job.partner} still parked after ${PARK_RETURN_ATTEMPTS} ring-backs; the switch's last resort applies`);
    return;
  }
  const devices = await __parkerDevices(job.owner, job.domain);
  const next = () => __scheduleParkReturn({ ...job, attempt: job.attempt + 1 }, PARK_RETRY_SECONDS);
  if (!devices.length) {
    console.log(`Park: ring-back ${job.attempt}/${PARK_RETURN_ATTEMPTS} for ${job.partner}: ${job.owner} has no phone registered; caller stays parked`);
    next();
    return;
  }
  const clean = (value: string) => String(value || "").replace(/[^0-9A-Za-z +._-]/g, "").trim().slice(0, 40);
  const label = clean(job.callerName) || clean(job.callerNumber) || "caller";
  const vars = [
    "ignore_early_media=true",
    `originate_timeout=${PARK_RING_SECONDS}`,
    `origination_caller_id_name='Parked: ${label}'`,
    `origination_caller_id_number=${clean(job.callerNumber).replace(/[^0-9+]/g, "") || "0"}`,
    `sip_h_X-Domain=${job.domain}`,
    `park_return_for=${job.partner}`,
  ].join(",");
  const dial = devices.map((device) => `user/${device}@${job.domain}`).join(",");
  console.log(`Park: ring-back ${job.attempt}/${PARK_RETURN_ATTEMPTS} for ${job.partner} -> ${devices.join(",")}`);
  await ESLController.event(
    { command: "originate", arg: `{${vars}}${dial} &park()`, fsServer },
    async (result: any) => {
      const body = String(typeof result?.getBody === "function" ? result.getBody() : result?.body || result || "").trim();
      const answered = /^\+OK\s+([0-9a-f-]{36})/i.exec(body);
      if (!answered) {
        console.log(`Park: ring-back ${job.attempt} for ${job.partner} not answered (${body.slice(0, 60)}); caller stays parked`);
        next();
        return;
      }
      const parkerLeg = answered[1];
      /* Somebody may have picked the caller up while the parker's phone rang. */
      if ((await __stillParked(job.partner, job.lot)) === false) {
        await ESLController.api("uuid_kill", `${parkerLeg} NORMAL_CLEARING`);
        return;
      }
      const bridged = String(await ESLController.api("uuid_bridge", `${parkerLeg} ${job.partner}`)).trim();
      console.log(`Park: ring-back ${job.attempt} answered on ${parkerLeg}, bridge to ${job.partner}: ${bridged || "none"}`);
      if (!bridged.startsWith("+OK")) {
        await ESLController.api("uuid_kill", `${parkerLeg} NORMAL_CLEARING`);
        next();
      }
    },
  );
}

'''

OWNER_ANCHOR = '    const partner = (await getvar(leg, "signal_bond")) || (await getvar(leg, "bridge_uuid"));\n'
OWNER_CHECK = r'''    /* MCM_PARK_OWNER: socket-api now names the asker from the token
       (MCM_PARK_LOCK). The leg must be theirs: a browser's own leg carries
       their login as sip_from_user (calls they place) or dialed_user /
       presence_id (calls they receive). */
    if (data?.token_stamped) {
      const login = (value: string) => String(value || "").split("@")[0].replace(/_(web|hw|p\d+)$/, "").trim();
      const channel = await getvar(leg, "channel_name");
      const owners = new Set(
        [
          await getvar(leg, "sip_from_user"),
          await getvar(leg, "dialed_user"),
          await getvar(leg, "presence_id"),
          channel.includes(".invalid") ? "" : channel.split("/").pop() || "",
        ]
          .map(login)
          .filter(Boolean),
      );
      if (!owners.has(owner)) {
        console.warn(`Park: refused, leg ${leg} belongs to ${Array.from(owners).join("/") || "nobody known"}, not ${owner}`);
        return;
      }
    }
'''

TIMEOUT_OLD = "    const timeout = Math.min(900, Math.max(30, Number(process.env.PARK_TIMEOUT_SECONDS) || 120));\n"
TIMEOUT_NEW = "    const timeout = PARK_LAST_RESORT_SECONDS; /* MCM_PARK_RETURN: the call manager rings back first */\n"

SCHEDULE_OLD = '''    if (!reply.startsWith("+OK")) return;
    /* The customer is in the lot; the agent's own leg has nobody on it now. */
'''
SCHEDULE_NEW = '''    if (!reply.startsWith("+OK")) return;
    if (safe(owner)) {
      __scheduleParkReturn(
        { partner, lot, owner: safe(owner), domain: legDomain, callerNumber, callerName, attempt: 1 },
        PARK_TIMEOUT_SECONDS,
      );
    }
    /* The customer is in the lot; the agent's own leg has nobody on it now. */
'''


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    call = Path(sys.argv[1]) / "src" / "controllers" / "CallController.ts"
    text = call.read_text()
    if MARKER in text:
        print("CallController park return: already applied")
        return
    if "MCM_PARK_V2" not in text:
        raise SystemExit("CallController.ts: patch_esl_park_v2.py is not in place; apply it first")
    for anchor in (HELPERS_ANCHOR, TIMEOUT_OLD, SCHEDULE_OLD, OWNER_ANCHOR):
        if text.count(anchor) != 1:
            raise SystemExit(f"CallController.ts: expected one '{anchor.strip()[:60]}', found {text.count(anchor)}")
    text = text.replace(HELPERS_ANCHOR, HELPERS + HELPERS_ANCHOR)
    text = text.replace(TIMEOUT_OLD, TIMEOUT_NEW)
    text = text.replace(SCHEDULE_OLD, SCHEDULE_NEW)
    text = text.replace(OWNER_ANCHOR, OWNER_CHECK + OWNER_ANCHOR)
    call.write_text(text)
    print("CallController park return: applied")


if __name__ == "__main__":
    main()
