#!/usr/bin/env python3
"""
ws-contact-reaper - expire a FreeSWITCH registration the moment its WebSocket dies.

WHY THIS EXISTS
---------------
On 104 the registrar is FreeSWITCH, not Kamailio (`kamcmd ul.dump` has zero
domains).  Kamailio proxies REGISTER and stamps the browser's contact with
`;alias=<ip>~<port>~6`, which pins that contact to ONE TCP/TLS connection.
When the browser's WebSocket goes away, FreeSWITCH keeps the contact until it
expires - measured on 16 Sep 2026 at EXPSECS up to 180 - and keeps handing it
out.  Measured the same morning, three samples 20 s apart:

    ws=50 regs=42 dead_contacts=12   (16 Sep 08:36:41 UTC)
    ws=50 regs=42 dead_contacts=12   (16 Sep 08:37:01 UTC)
    ws=50 regs=42 dead_contacts=12   (16 Sep 08:37:21 UTC)

i.e. ~28% of registered browser contacts point at a socket that no longer
exists.  `sofia_contact */1000_web@<realm>` returns those dead contacts inside
its comma list, and FreeSWITCH keeps only the FIRST element of a user/ leg's
comma list inside any multi-leg bridge (see the project note
"user-leg-fanout-collapses-in-forked-bridge"), so one dead contact at the head
of the list is enough to make the person not ring at all.

WHAT IT DOES
------------
Follows the Kamailio journal.  Kamailio already logs, at INFO, one line per
closed socket (event_route[websocket:closed] in /etc/kamailio/include/routing.cfg):

    INFO: <script>: [123]: websocket connection from 49.200.217.10:55702 has closed

For each such line it waits `--grace` seconds (the browser reconnects and
re-REGISTERs by itself in about 2 s; JsSIP registers on transport-connected),
then re-reads BOTH sides of the truth:

  * `kamcmd ws.dump`                           - the sockets Kamailio still has
  * `sofia status profile internal reg`        - Call-ID + Contact per registration

and expires a registration only when ALL of these hold:

  1. the contact is a WebSocket contact (`transport=ws` in the contact URI) -
     desk phones (udp/tcp/tls) are never touched;
  2. its `alias=` is exactly the ip~port of the socket that closed;
  3. that ip:port is NOT back in `kamcmd ws.dump` (the tab did not come back on
     the same socket);
  4. the registration is still there at flush time;
  5. no OTHER contact sharing the same Call-ID is on a live socket.  The live
     dry run on 16 Sep 08:55 UTC showed one Call-ID carrying two contacts, and
     flush_inbound_reg addresses a registration by Call-ID, so flushing one
     would take the other with it.

Then it runs, per registration, exactly:

    fs_cli -x "sofia profile internal flush_inbound_reg <Call-ID>"

which removes that ONE contact and nothing else.  It never restarts anything.

SAFETY
------
* Default mode is DRY RUN.  `--apply` is required to actually flush.
* It only ever flushes a contact whose alias matches a socket Kamailio told us
  had closed AND which is not in ws.dump at flush time.
* Worst case if it is wrong: a live tab loses its registration and JsSIP
  re-registers within seconds (it re-registers on transport-connected).  The
  contact it would have lost was, by construction, unreachable anyway.
* It writes nothing to MySQL or Mongo and touches no config file.

USAGE
-----
    ws_contact_reaper.py --self-test            # pure unit tests, no system access
    ws_contact_reaper.py --once --seconds 60    # watch for 60 s, DRY RUN, then report
    ws_contact_reaper.py                        # follow forever, DRY RUN
    ws_contact_reaper.py --apply                # follow forever and actually flush
"""

import argparse
import json
import re
import shlex
import subprocess
import sys
import threading
import time
from collections import deque

CLOSE_RE = re.compile(
    r"websocket connection from (?P<ip>\d{1,3}(?:\.\d{1,3}){3}):(?P<port>\d{1,5}) has closed"
)
WS_DUMP_RE = re.compile(r"wss?:(?P<ip>\d{1,3}(?:\.\d{1,3}){3}):(?P<port>\d{1,5})\s*->")
ALIAS_RE = re.compile(r"alias=(?P<ip>\d{1,3}(?:\.\d{1,3}){3})~(?P<port>\d{1,5})~")

FS_CONTAINER = "mcm-freeswitch"
FS_PROFILE = "internal"


# ---------------------------------------------------------------- pure logic
# Everything below this line is a pure function of its arguments so that
# --self-test can prove the decision rules without touching the live box.


def parse_close_lines(text):
    """['... from 1.2.3.4:5 has closed', ...] -> [('1.2.3.4', 5), ...]"""
    out = []
    for m in CLOSE_RE.finditer(text or ""):
        out.append((m.group("ip"), int(m.group("port"))))
    return out


def parse_ws_dump(text):
    """`kamcmd ws.dump` output -> set of ('ip', port) still open."""
    return {(m.group("ip"), int(m.group("port"))) for m in WS_DUMP_RE.finditer(text or "")}


def parse_sofia_reg(text):
    """`sofia status profile internal reg` -> list of registration dicts.

    Each dict: {call_id, user, contact, alias (ip,port) or None, is_ws bool}
    """
    regs = []
    cur = {}
    for raw in (text or "").splitlines():
        line = raw.strip()
        if line.startswith("Call-ID:"):
            if cur.get("call_id"):
                regs.append(_finish_reg(cur))
            cur = {"call_id": line.split(":", 1)[1].strip()}
        elif line.startswith("User:"):
            cur["user"] = line.split(":", 1)[1].strip()
        elif line.startswith("Contact:"):
            cur["contact"] = line.split(":", 1)[1].strip()
    if cur.get("call_id"):
        regs.append(_finish_reg(cur))
    return [r for r in regs if r["call_id"]]


def _finish_reg(cur):
    contact = cur.get("contact", "")
    m = ALIAS_RE.search(contact)
    return {
        "call_id": cur.get("call_id", ""),
        "user": cur.get("user", ""),
        "contact": contact,
        "alias": (m.group("ip"), int(m.group("port"))) if m else None,
        # transport=ws covers both ws and wss contacts as Kamailio writes them.
        "is_ws": "transport=ws" in contact,
    }


def decide_flush(regs, live_sockets, closed):
    """Which registrations should be expired for this closed socket?

    regs          - output of parse_sofia_reg
    live_sockets  - output of parse_ws_dump
    closed        - ('ip', port) that Kamailio said had closed

    Returns the list of registrations to flush (normally 0 or 1).

    Rule 5 below was added after the first live dry run (16 Sep 08:55 UTC):
    `sofia status profile internal reg` really can list the SAME Call-ID twice
    with two different contacts, and flush_inbound_reg addresses a registration
    BY CALL-ID, so flushing one would take the other with it.  If any contact
    sharing that Call-ID is still on a live socket, the whole Call-ID is left
    alone - a dead contact that survives another 180 s is far cheaper than
    killing a live one.
    """
    if closed in live_sockets:
        # The peer came back on the very same source port. Leave it alone.
        return []
    live_call_ids = {
        r["call_id"] for r in regs if r["alias"] is not None and r["alias"] in live_sockets
    }
    out = []
    for r in regs:
        if not r["is_ws"]:
            continue  # desk phone - never touched
        if r["alias"] != closed:
            continue
        if r["call_id"] in live_call_ids:
            continue  # this Call-ID also has a live contact; flushing is not safe
        out.append(r)
    return out


def flush_command(call_id):
    """The exact fs_cli command used to expire one registration."""
    return [
        "docker",
        "exec",
        FS_CONTAINER,
        "fs_cli",
        "-x",
        "sofia profile %s flush_inbound_reg %s" % (FS_PROFILE, call_id),
    ]


# ------------------------------------------------------------- system access


def _run(cmd, timeout=15):
    try:
        p = subprocess.run(
            cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout
        )
        return p.returncode, p.stdout.decode("utf-8", "replace")
    except Exception as exc:  # noqa: BLE001 - a reaper must never die on a tool
        return 1, "reaper: %s failed: %s" % (" ".join(cmd), exc)


def read_ws_dump():
    rc, out = _run(["kamcmd", "ws.dump"])
    if rc != 0:
        return None, out
    return parse_ws_dump(out), out


def read_sofia_reg():
    rc, out = _run(
        [
            "docker",
            "exec",
            FS_CONTAINER,
            "fs_cli",
            "-x",
            "sofia status profile %s reg" % FS_PROFILE,
        ],
        timeout=30,
    )
    if rc != 0:
        return None, out
    return parse_sofia_reg(out), out


def log(obj):
    obj["ts"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    sys.stdout.write(json.dumps(obj, sort_keys=True) + "\n")
    sys.stdout.flush()


class Reaper(object):
    def __init__(self, grace, apply_changes, batch):
        self.grace = grace
        self.apply = apply_changes
        self.batch = batch
        self.pending = deque()  # (due_monotonic, ip, port)
        self.lock = threading.Lock()
        self.stats = {"closed": 0, "flushed": 0, "skipped_live": 0, "no_match": 0, "errors": 0}

    def note_close(self, ip, port):
        with self.lock:
            self.pending.append((time.monotonic() + self.grace, ip, port))
            self.stats["closed"] += 1

    def _due(self):
        now = time.monotonic()
        due = []
        with self.lock:
            while self.pending and self.pending[0][0] <= now:
                due.append(self.pending.popleft())
        return due

    def tick(self):
        due = self._due()
        if not due:
            return
        live, live_raw = read_ws_dump()
        if live is None:
            self.stats["errors"] += 1
            log({"event": "ws_dump_failed", "detail": live_raw[:200]})
            return
        regs, regs_raw = read_sofia_reg()
        if regs is None:
            self.stats["errors"] += 1
            log({"event": "sofia_reg_failed", "detail": regs_raw[:200]})
            return
        for _due_at, ip, port in due:
            closed = (ip, port)
            if closed in live:
                self.stats["skipped_live"] += 1
                log({"event": "skip_socket_back", "peer": "%s:%d" % closed})
                continue
            victims = decide_flush(regs, live, closed)
            if not victims:
                self.stats["no_match"] += 1
                log({"event": "no_stale_contact", "peer": "%s:%d" % closed})
                continue
            for r in victims:
                cmd = flush_command(r["call_id"])
                if not self.apply:
                    self.stats["flushed"] += 1
                    log(
                        {
                            "event": "would_flush",
                            "peer": "%s:%d" % closed,
                            "user": r["user"],
                            "call_id": r["call_id"],
                            "cmd": " ".join(shlex.quote(c) for c in cmd),
                        }
                    )
                    continue
                rc, out = _run(cmd, timeout=20)
                ok = rc == 0 and "-ERR" not in out
                self.stats["flushed" if ok else "errors"] += 1
                log(
                    {
                        "event": "flushed" if ok else "flush_failed",
                        "peer": "%s:%d" % closed,
                        "user": r["user"],
                        "call_id": r["call_id"],
                        "reply": out.strip()[:200],
                    }
                )

    def follow(self, seconds=None):
        args = ["journalctl", "-u", "kamailio", "-f", "-n", "0", "-o", "cat"]
        proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        started = time.monotonic()
        log(
            {
                "event": "start",
                "mode": "apply" if self.apply else "dry-run",
                "grace_s": self.grace,
                "batch_s": self.batch,
            }
        )

        def pump():
            for raw in proc.stdout:
                line = raw.decode("utf-8", "replace")
                for ip, port in parse_close_lines(line):
                    self.note_close(ip, port)

        t = threading.Thread(target=pump, daemon=True)
        t.start()
        try:
            while True:
                time.sleep(self.batch)
                self.tick()
                if seconds is not None and time.monotonic() - started >= seconds:
                    break
        except KeyboardInterrupt:
            pass
        finally:
            proc.terminate()
        # drain whatever is left without waiting out the grace
        with self.lock:
            leftover = list(self.pending)
            self.pending.clear()
        if leftover:
            with self.lock:
                self.pending.extend([(0, ip, port) for _d, ip, port in leftover])
            self.tick()
        log({"event": "stop", "stats": self.stats})
        return self.stats


# ------------------------------------------------------------------ selftest

SAMPLE_REG = """Registrations:
=================================================================================================
Call-ID:    \tulmtcoa5rqnkitu76tvrjh
User:       \t1000_web@1787400463485.mycountrymobile.com
Contact:    \t"" <sip:zukrcbhrzx@zukrcbhrzx.invalid;transport=ws;alias=103.158.49.98~52732~6;fs_path=%3Csip%3A127.0.0.1%3A4060%3Blr%3E>
Agent:      \tJsSIP 3.13.8
Status:     \tRegistered(UDP)(unknown) EXP(2026-09-16 08:52:13) EXPSECS(173)

Call-ID:    \t0rae3ug2oobpv4kurq249a
User:       \t1000_web@1787400463485.mycountrymobile.com
Contact:    \t"" <sip:s9q1f94c@5sjje4toevop.invalid;transport=ws;alias=49.200.217.10~62847~6;fs_path=%3Csip%3A127.0.0.1%3A4060%3Blr%3E>
Agent:      \tJsSIP 3.13.8
Status:     \tRegistered(UDP)(unknown) EXP(2026-09-16 08:51:35) EXPSECS(135)

Call-ID:    \tdeskphone-call-id-0001
User:       \t4061_p1@1787400463485.mycountrymobile.com
Contact:    \t"" <sip:4061_p1@10.0.0.9:5060;transport=udp>
Agent:      \tCisco/SPA942
Status:     \tRegistered(UDP)(unknown) EXP(2026-09-16 09:10:00) EXPSECS(900)
"""

SAMPLE_WS = """{
\tconnections: {
\t\t4102: wss:103.158.49.98:52732 -> wss:104.194.8.181:8080 (state: OPEN,  last used 13s ago, sub-protocol: sip)
\t\t4211: wss:49.200.217.10:55272 -> wss:104.194.8.181:8080 (state: OPEN,  last used 5s ago, sub-protocol: sip)
\t}
\tinfo: {
\t\twscounter: 2
\t}
}
"""


# Two contacts under ONE Call-ID: one on a socket that is still in ws.dump
# (103.158.49.98:52732), one on a socket that closed (49.200.217.10:62847).
# Seen for real on 104 on 16 Sep 2026 (call_id t8e9c4rkfgvt1io988bt0g).
SAMPLE_REG_SHARED_CALLID = """Registrations:
Call-ID:    \tshared-call-id-0001
User:       \t1000_web@1785851118409.mycountrymobile.com
Contact:    \t"" <sip:aaa@aaa.invalid;transport=ws;alias=103.158.49.98~52732~6>

Call-ID:    \tshared-call-id-0001
User:       \t1000_web@1785851118409.mycountrymobile.com
Contact:    \t"" <sip:bbb@bbb.invalid;transport=ws;alias=49.200.217.10~62847~6>
"""


def self_test():
    failures = []

    def check(name, got, want):
        if got != want:
            failures.append("%s: got %r want %r" % (name, got, want))

    # --- parsing
    closes = parse_close_lines(
        "INFO: <script>: [123]: websocket connection from 49.200.217.10:55702 has closed\n"
        "INFO: <script>: [123]: some other line\n"
        "INFO: <script>: [123]: websocket connection from 103.158.49.98:1 has closed\n"
    )
    check("parse_close_lines", closes, [("49.200.217.10", 55702), ("103.158.49.98", 1)])
    check("parse_close_lines empty", parse_close_lines(""), [])
    check("parse_close_lines none", parse_close_lines(None), [])

    live = parse_ws_dump(SAMPLE_WS)
    check("parse_ws_dump", live, {("103.158.49.98", 52732), ("49.200.217.10", 55272)})
    check("parse_ws_dump empty", parse_ws_dump(""), set())

    regs = parse_sofia_reg(SAMPLE_REG)
    check("parse_sofia_reg count", len(regs), 3)
    check("parse_sofia_reg call_id", regs[0]["call_id"], "ulmtcoa5rqnkitu76tvrjh")
    check("parse_sofia_reg alias", regs[1]["alias"], ("49.200.217.10", 62847))
    check("parse_sofia_reg is_ws", [r["is_ws"] for r in regs], [True, True, False])
    check("parse_sofia_reg empty", parse_sofia_reg(""), [])

    # --- decision rules
    # 1. a stale ws contact whose socket is gone IS flushed
    got = decide_flush(regs, live, ("49.200.217.10", 62847))
    check("flush stale ws contact", [r["call_id"] for r in got], ["0rae3ug2oobpv4kurq249a"])

    # 2. a contact whose socket is STILL in ws.dump is never flushed
    check("keep live contact", decide_flush(regs, live, ("103.158.49.98", 52732)), [])

    # 3. a desk phone is never flushed, even if we are handed its address
    desk_only = [r for r in regs if not r["is_ws"]]
    check("never flush desk phone", decide_flush(desk_only, set(), ("10.0.0.9", 5060)), [])

    # 4. a closed socket that matches no registration flushes nothing
    check("no match", decide_flush(regs, live, ("8.8.8.8", 9999)), [])

    # 5. same ip, different port, must not match
    check("port must match", decide_flush(regs, live, ("49.200.217.10", 62848)), [])

    # 5b. a Call-ID that ALSO has a live contact is never flushed, even though
    #     one of its contacts is on a socket that closed. flush_inbound_reg
    #     addresses the whole Call-ID, so it would take the live one with it.
    shared = parse_sofia_reg(SAMPLE_REG_SHARED_CALLID)
    check("shared call-id parsed", len(shared), 2)
    check(
        "never flush a Call-ID that still has a live contact",
        decide_flush(shared, live, ("49.200.217.10", 62847)),
        [],
    )
    # ... but with NO live contact for that Call-ID, it is flushed
    check(
        "shared Call-ID with no live contact is flushed",
        [r["alias"] for r in decide_flush(shared, set(), ("49.200.217.10", 62847))],
        [("49.200.217.10", 62847)],
    )

    # 6. the command is exactly one flush_inbound_reg by Call-ID
    check(
        "flush_command",
        flush_command("abc123"),
        [
            "docker",
            "exec",
            "mcm-freeswitch",
            "fs_cli",
            "-x",
            "sofia profile internal flush_inbound_reg abc123",
        ],
    )

    if failures:
        for f in failures:
            print("FAIL " + f)
        print("%d checks failed" % len(failures))
        return 1
    print("self-test OK (16 checks)")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--apply", action="store_true", help="actually flush (default: dry run)")
    ap.add_argument("--grace", type=float, default=8.0, help="seconds to wait before judging a closed socket (default 8)")
    ap.add_argument("--batch", type=float, default=5.0, help="seconds between evaluation passes (default 5)")
    ap.add_argument("--seconds", type=float, default=None, help="stop after N seconds (for a measured run)")
    ap.add_argument("--once", action="store_true", help="same as --seconds if given; exits after the run")
    ap.add_argument("--self-test", action="store_true", help="run the pure unit tests and exit")
    args = ap.parse_args()

    if args.self_test:
        return self_test()

    seconds = args.seconds
    if args.once and seconds is None:
        seconds = 60.0
    stats = Reaper(args.grace, args.apply, args.batch).follow(seconds)
    return 0 if stats["errors"] == 0 else 2


if __name__ == "__main__":
    sys.exit(main())
