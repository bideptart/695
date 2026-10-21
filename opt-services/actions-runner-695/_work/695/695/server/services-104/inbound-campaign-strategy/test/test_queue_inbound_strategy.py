#!/usr/bin/env python3
"""MCM_INBOUND_CAMPAIGN_STRATEGY_V1 - queue-agent-service rules on a patched COPY.

    python3 -m unittest server/services-104/inbound-campaign-strategy/test/test_queue_inbound_strategy.py

No database and no switch: the roster, the dialler's holds, the event socket
and the channel list are fakes. The copy starts from a file WITHOUT this
patch: the live file when it is not patched yet, else the newest
.bak-inbound-strategy-* backup without the marker. MCM_CAMPAIGN_DELIVERY_V1
and MCM_CAMPAIGN_TARGETED_V1 are applied to the copy first when the base
lacks them, so the tests run on what production runs.

QAS_FILE names the file to start from (default: the production one, read only).
"""
import glob
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
KITS = os.path.join(HERE, "..", "..")
PATCHER = os.path.join(HERE, "..", "patch_queue_inbound_strategy.py")
TARGETED = os.path.join(KITS, "campaign-targeted", "patch_queue_targeted.py")
DELIVERY = os.path.join(KITS, "campaign-delivery", "patch_queue_service.py")
LIVE = os.environ.get("QAS_FILE", "/opt/queue-agent-service/queue_agent_service.py")
MARK = "MCM_INBOUND_CAMPAIGN_STRATEGY_V1"
DOMAIN = "1788355756574.mycountrymobile.com"
# 21 Oct 2026: Inbound campaign "Test Inbound 2".
QUEUE_ID = "6ad5ad43aef992403f3fe569"
CAMPAIGN_ID = "6ad5ad43aef992403f3fe574"
NOW = 1792568480  # 21 Oct 2026 07:41:20 UTC, the lead rang in
CALLER = "a246f24d-6a3a-4fb9-bfa7-f89bbd40b20c"  # the 07:41 caller's channel
# A dialler-placed lead of an outbound campaign on the same kind of queue.
LEAD = ("eee9d159-627a-411a-8b99-639e53e4c945", "6bd50aae-6627-4c93-aa03-aeeab4a622db")
USERS = {"8706": "3be82736-381c-4245-8344-162c8111382c", "1000": "5ac58f2a-a4b3-4e91-b17b-3012056ba135",
         "2000": "u-2000"}

_WORK = tempfile.mkdtemp(prefix="mcm-qas-inbound-strategy-")


def _read(path, mode="r"):
    with open(path, mode) as fh:
        return fh.read()


def base_file():
    if os.path.exists(LIVE) and MARK not in _read(LIVE):
        return LIVE
    for path in sorted(glob.glob(LIVE + ".bak-inbound-strategy-*"), key=os.path.getmtime, reverse=True):
        if MARK not in _read(path):
            return path
    return None


BASE = base_file()


def _run(patcher, path):
    out = subprocess.run([sys.executable, patcher, path, "--apply"], capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr


def _copy(name):
    """The base, with DELIVERY and TARGETED under it as on production."""
    dst = os.path.join(_WORK, name)
    os.makedirs(dst, exist_ok=True)
    path = os.path.join(dst, "queue_agent_service.py")
    shutil.copy(BASE, path)
    shutil.copy(os.path.join(os.path.dirname(LIVE), "queue_exit.py"), os.path.join(dst, "queue_exit.py"))
    if "MCM_CAMPAIGN_DELIVERY_V1" not in _read(path):
        _run(DELIVERY, path)
    if "MCM_CAMPAIGN_TARGETED_V1" not in _read(path):
        _run(TARGETED, path)
    return path


def _load(path, alias):
    sys.path.insert(0, os.path.dirname(path))
    try:
        sys.modules.pop("queue_exit", None)
        spec = importlib.util.spec_from_file_location(alias, path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        sys.path.pop(0)


def login(ext):
    return "%s@%s" % (ext, DOMAIN)


def agent(ext, status="Available", state="Waiting", idle_since=None, **extra):
    row = {
        "queue_uuid": QUEUE_ID, "name": login(ext),
        "contact": "user/%s_web@%s" % (ext, DOMAIN), "status": status, "state": state,
        "max_no_answer": 3, "wrap_up_time": 0, "last_bridge_end": idle_since if idle_since is not None else NOW - 300,
        "last_status_change": NOW - 600, "no_answer_count": 0,
        "user_detail": {"extension": ext, "user_uuid": USERS.get(ext, "u-" + ext),
                        "first_name": {"8706": "Neel", "1000": "hamza"}.get(ext, "Agent"),
                        "last_name": {"8706": "Sahani", "1000": "user"}.get(ext, ext)},
    }
    row.update(extra)
    return row


def tiers_of(*exts):
    return {login(e): {"level": i, "position": 0, "state": "Ready"} for i, e in enumerate(exts)}


def queue_row(strategy="ring-all"):
    return {"_id": QUEUE_ID, "name": "Test Inbound 2", "extension": "4420", "domain": DOMAIN,
            "type": "CAMPAIGN", "settings": {"ring_strategy": {"label": strategy, "value": strategy}}}


class Fakes:
    """The switch's channel variables, the dialler's holds and the join list."""

    def __init__(self):
        self.vars = {}
        self.holds = {}
        self.roster = {USERS["8706"], USERS["1000"], USERS["2000"]}
        self.roster_fails = False
        self.esl_down = False
        self.esl_calls = []

    def esl(self, command):
        self.esl_calls.append(command)
        if self.esl_down:
            return ""
        parts = command.split()
        if parts[0] != "uuid_getvar":
            return ""
        chan = self.vars.get(parts[1])
        if chan is None:
            return "-ERR No such channel!"
        return chan.get(parts[2], "_undef_")

    def find_one(self, collection, query, projection=None):
        assert collection == "agent_reservations", collection
        for name, doc in self.holds.items():
            if doc.get("call_id") == query.get("call_id"):
                return dict(doc, _id=name)
        return None

    def find(self, collection, query, projection=None, limit=0, sort=None):
        assert collection == "campaign_event_logs", collection
        if self.roster_fails:
            raise RuntimeError("database unreachable")
        return [{"userDetail": [{"user_uuid": u} for u in sorted(self.roster)]}]

    def live_holds(self, now=None):
        now = NOW if now is None else now
        return {name: dict(doc, _id=name) for name, doc in self.holds.items() if doc.get("expires_at", 0) > now}

    def rang_in(self, call_uuid=CALLER, flag="1", kind="INBOUND"):
        """What MCM_INBOUND_CAMPAIGN_V1's dialplan puts on a customer who rings in."""
        chan = {"sip_h_X-CampaignType": kind, "sip_h_X-CampaignUuid": CAMPAIGN_ID,
                "sip_h_X-CampaignRoute": "NUMBER", "sip_h_X-ContactType": "LEAD"}
        if flag is not None:
            chan["sip_h_X-CampaignInbound"] = flag
        self.vars[call_uuid] = chan

    def dialled(self, call_uuid, cid, held_for, kind="PROGRESSIVE"):
        """A lead the dialler placed for one agent."""
        self.vars[call_uuid] = {"sip_h_X-cid": cid, "sip_h_X-CampaignType": kind,
                                "sip_h_X-CampaignUuid": CAMPAIGN_ID}
        if held_for:
            self.holds[login(held_for)] = {"call_id": cid, "queue_id": QUEUE_ID, "campaign_id": CAMPAIGN_ID,
                                           "extension": held_for, "agent_name": "Neel Sahani",
                                           "expires_at": NOW + 30}


def wire(mod, fakes):
    mod.log = lambda *a, **k: None
    mod.busy_agent_names = lambda now=None: set()
    mod._esl_api = fakes.esl
    mod.find_one_doc = fakes.find_one
    mod.find_docs = fakes.find
    mod.held_agent_names = fakes.live_holds
    mod.update_agent = lambda *a, **k: True
    mod.callers_ahead = lambda *a, **k: 0
    mod.record_pace = lambda *a, **k: None
    mod.wait_estimate = lambda *a, **k: (1, 0)
    mod.last_agent_for = lambda *a, **k: None
    with mod._calls_lock:
        mod._calls.clear()
    with mod._campaign_rosters_lock:
        mod._campaign_rosters.clear()
    with mod._ringing_lock:
        mod._ringing.clear()
    with mod._cache_lock:
        mod._agent_cache.clear()
    return mod


def names(agents):
    return [r["name"].split("@")[0] for r in agents]


@unittest.skipUnless(BASE, "no unpatched queue_agent_service.py (live file or .bak-inbound-strategy-* backup)")
class InboundCampaignStrategy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = _copy("patched")
        out = subprocess.run([sys.executable, PATCHER, path, "--apply"], capture_output=True, text=True)
        assert out.returncode == 0, out.stdout + out.stderr
        cls.Q = _load(path, "qas_inbound_strategy")
        cls.O = _load(_copy("before"), "qas_inbound_before")

    def setUp(self):
        self.fakes = Fakes()
        wire(self.Q, self.fakes)
        wire(self.O, self.fakes)
        self.rows = [agent("8706", idle_since=NOW - 100), agent("1000", idle_since=NOW - 500)]
        self.tiers = tiers_of("8706", "1000")

    def poll(self, call_uuid=CALLER, strategy="ring-all", waited=0, rows=None, tried=(), mod=None, now=NOW):
        mod = mod or self.Q
        rows = rows if rows is not None else self.rows
        entry = mod.call_memory(call_uuid, now - waited)
        with mod._calls_lock:
            entry.update({"last_seen": now, "queue": QUEUE_ID, "strategy": strategy})
        decision = mod.plan_for(queue_row(strategy), rows, self.tiers, strategy, waited, tried, now)
        mod.campaign_targeted(queue_row(strategy), rows, self.tiers, decision, call_uuid, entry,
                              {}, waited, tried, now)
        return decision

    # -- 21 Oct 07:41, as it was -------------------------------------------
    def test_21_oct_before_ring_all_rang_one(self):
        self.fakes.rang_in()
        got = self.poll(mod=self.O)
        self.assertEqual(len(got["agents"]), 1)
        self.assertFalse(got["rings_together"])
        self.assertIn("one at a time", got["reason"])

    # -- the fixtures the fix is held to -------------------------------------
    def test_ring_all_two_joined_free_agents_ring_together(self):
        self.fakes.rang_in()
        got = self.poll()
        self.assertEqual(sorted(names(got["agents"])), ["1000", "8706"])
        self.assertTrue(got["rings_together"])
        self.assertTrue(got["routing"].get("inbound_campaign"))

    def test_ring_all_one_agent_on_a_call_rings_only_the_free_one(self):
        self.fakes.rang_in()
        rows = [agent("8706", status="In a queue call", state="In a queue call"), agent("1000")]
        got = self.poll(rows=rows)
        self.assertEqual(names(got["agents"]), ["1000"])
        self.assertTrue(got["rings_together"])

    def test_longest_idle_rings_one_at_a_time_longest_idle_first(self):
        self.fakes.rang_in()
        got = self.poll(strategy="longest-idle-agent")
        self.assertFalse(got["rings_together"])
        self.assertEqual(names(got["agents"])[0], "1000")  # idle since NOW-500, 8706 since NOW-100

    def test_one_at_a_time_passes_over_whoever_was_already_rung(self):
        self.fakes.rang_in()
        got = self.poll(strategy="longest-idle-agent", waited=46, tried={login("1000")})
        self.assertFalse(got["rings_together"])
        self.assertEqual(names(got["agents"]), ["8706"])

    def test_outbound_dialler_lead_with_a_target_is_unchanged(self):
        self.fakes.dialled(*LEAD, held_for="8706")
        got = self.poll(LEAD[0])
        self.assertEqual(names(got["agents"]), ["8706"])
        self.assertFalse(got["rings_together"])
        wire(self.O, self.fakes)
        before = self.poll(LEAD[0], mod=self.O)
        self.assertEqual((names(got["agents"]), got["rings_together"], got["reason"]),
                         (names(before["agents"]), before["rings_together"], before["reason"]))

    def test_outbound_progressive_without_a_hold_is_unchanged(self):
        self.fakes.dialled(*LEAD, held_for=None)
        got = self.poll(LEAD[0])
        wire(self.O, self.fakes)
        before = self.poll(LEAD[0], mod=self.O)
        self.assertEqual((names(got["agents"]), got["rings_together"], got["reason"]),
                         (names(before["agents"]), before["rings_together"], before["reason"]))
        self.assertFalse(got["rings_together"])

    def test_agent_who_has_not_joined_is_left_out(self):
        self.fakes.rang_in()
        self.fakes.roster = {USERS["8706"]}
        got = self.poll()
        self.assertEqual(names(got["agents"]), ["8706"])
        self.assertTrue(got["rings_together"])
        self.assertIn("not joined the campaign: 1000", got["reason"])

    def test_nobody_joined_rings_nobody_and_says_why(self):
        self.fakes.rang_in()
        self.fakes.roster = set()
        got = self.poll()
        self.assertEqual(names(got["agents"]), [])
        self.assertIn("not joined the campaign", got["reason"])

    def test_join_list_unreadable_falls_back_to_the_queue_status(self):
        self.fakes.rang_in()
        self.fakes.roster_fails = True
        got = self.poll()
        self.assertEqual(sorted(names(got["agents"])), ["1000", "8706"])

    def test_agent_with_a_dialled_lead_in_flight_is_left_out(self):
        self.fakes.rang_in()
        self.fakes.dialled(*LEAD, held_for="8706")
        got = self.poll()
        self.assertEqual(names(got["agents"]), ["1000"])
        self.assertIn("a lead of their own in flight: 8706", got["reason"])

    def test_no_inbound_flag_keeps_todays_one_at_a_time(self):
        self.fakes.rang_in(flag=None, kind="")
        got = self.poll()
        wire(self.O, self.fakes)
        self.fakes.rang_in(flag=None, kind="")
        before = self.poll(mod=self.O)
        self.assertEqual((names(got["agents"]), got["rings_together"]), (names(before["agents"]), False))

    def test_switch_unreachable_keeps_todays_behaviour_and_asks_again(self):
        self.fakes.rang_in()
        self.fakes.esl_down = True
        got = self.poll()
        self.assertFalse(got["rings_together"])
        self.fakes.esl_down = False
        got = self.poll(waited=1)
        self.assertTrue(got["rings_together"])
        self.assertEqual(sorted(names(got["agents"])), ["1000", "8706"])

    def test_the_flag_is_read_once_per_call(self):
        self.fakes.rang_in()
        self.poll()
        asked = len(self.fakes.esl_calls)
        self.poll(waited=3)
        self.poll(waited=6)
        self.assertEqual(len(self.fakes.esl_calls), asked)
        self.assertEqual(sum(1 for c in self.fakes.esl_calls if "X-CampaignInbound" in c), 1)

    def test_claimed_by_claims_everybody_it_would_ring(self):
        self.fakes.rang_in()
        self.poll()
        entry = self.Q._calls[CALLER]
        self.Q.cached_queue_agents = lambda key, loader, now=None: (self.rows, self.tiers, queue_row())
        try:
            self.assertEqual({n.split("@")[0] for n in self.Q.claimed_by(entry, NOW)}, {"8706", "1000"})
        finally:
            del self.Q.cached_queue_agents

    def test_http_ring_all_answers_both_and_writes_no_tried(self):
        """The whole path the switch takes: GET .../agents?strategy=ring-all&call_uuid=..."""
        self.fakes.rang_in()
        self.Q.cached_queue_agents = lambda key, loader, now=None: (self.rows, self.tiers, queue_row())
        server = self.Q.ThreadingHTTPServer(("127.0.0.1", 0), self.Q.QueueAgentHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            url = ("http://127.0.0.1:%d/api/callcenter/queues/%s/agents?strategy=ring-all&call_uuid=%s"
                   "&call_timeout=45&caller=%%2B12135103420" % (server.server_address[1], QUEUE_ID, CALLER))
            with urllib.request.urlopen(url, timeout=5) as res:
                body = json.loads(res.read())
            self.assertEqual(sorted(a["extension"] for a in body["agents"]), ["1000", "8706"])
            self.assertTrue(body["rings_together"])
            self.assertEqual(self.Q._calls[CALLER].get("tried"), {})
        finally:
            server.shutdown()
            server.server_close()
            del self.Q.cached_queue_agents


@unittest.skipUnless(BASE, "needs an unpatched queue_agent_service.py")
class PatcherRoundTrip(unittest.TestCase):
    def test_apply_then_revert_is_byte_identical(self):
        path = _copy("roundtrip")
        before = _read(path, "rb")
        for mode in ("--check", "--apply", "--apply", "--revert", "--revert"):
            out = subprocess.run([sys.executable, PATCHER, path, mode], capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, mode + ": " + out.stdout + out.stderr)
        self.assertEqual(_read(path, "rb"), before)

    def test_targeted_rollback_is_refused_underneath_and_ours_reverts(self):
        """TARGETED's revert cannot run while this sits on its code; ours comes out first."""
        path = _copy("both")
        subprocess.run([sys.executable, PATCHER, path, "--apply"], check=True, capture_output=True)
        out = subprocess.run([sys.executable, TARGETED, path, "--revert"], capture_output=True, text=True)
        self.assertNotEqual(out.returncode, 0)
        out = subprocess.run([sys.executable, PATCHER, path, "--revert"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout)
        out = subprocess.run([sys.executable, TARGETED, path, "--revert"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout)

    def test_a_file_without_targeted_is_refused(self):
        path = os.path.join(_WORK, "untargeted.py")
        shutil.copy(_copy("untargeted"), path)
        subprocess.run([sys.executable, TARGETED, path, "--revert"], check=True, capture_output=True)
        out = subprocess.run([sys.executable, PATCHER, path, "--apply"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 1)
        self.assertIn("STOPPING", out.stdout)
        self.assertNotIn(MARK, _read(path))


def tearDownModule():
    shutil.rmtree(_WORK, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
