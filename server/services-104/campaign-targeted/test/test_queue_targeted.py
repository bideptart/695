#!/usr/bin/env python3
"""MCM_CAMPAIGN_TARGETED_V1 - queue-agent-service rules on a patched COPY.

    python3 -m unittest server/services-104/campaign-targeted/test/test_queue_targeted.py

No database and no switch: the roster, the dialer's holds, the event socket
and the channel list are fakes. The copy starts from a file WITHOUT this
patch: the live file when it is not patched yet, else the newest
.bak-targeted-* backup without the marker (the live file may already carry
it). MCM_CAMPAIGN_DELIVERY_V1 is applied to the copy first when the base
lacks it, so the tests run on what production will run.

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
PATCHER = os.path.join(HERE, "..", "patch_queue_targeted.py")
DELIVERY = os.path.join(HERE, "..", "..", "campaign-delivery", "patch_queue_service.py")
LIVE = os.environ.get("QAS_FILE", "/opt/queue-agent-service/queue_agent_service.py")
MARK = "MCM_CAMPAIGN_TARGETED_V1"
DELIVERY_MARK = "MCM_CAMPAIGN_DELIVERY_V1"
DOMAIN = "1788355756574.mycountrymobile.com"
QUEUE_ID = "6ad0614a7e1b8fc902162b56"
CAMPAIGN_ID = "6ad0614a7e1b8fc902162b69"
NOW = 1792048845  # 15 Oct 2026 07:20:45 UTC, the first lead answered
# The two leads of 15 Oct: the queue's call_uuid and the dialer's sip id.
LEAD_8706 = ("eee9d159-627a-411a-8b99-639e53e4c945", "6bd50aae-6627-4c93-aa03-aeeab4a622db")
LEAD_1000 = ("9f234250-5501-47c8-a089-532182a618e1", "31569b45-abd1-4fe9-a6cf-16e3c8b46a50")
USERS = {"8706": "u-8706", "1000": "u-1000", "2000": "u-2000", "3000": "u-3000"}

_WORK = tempfile.mkdtemp(prefix="mcm-qas-targeted-")


def _read(path, mode="r"):
    with open(path, mode) as fh:
        return fh.read()


def base_file():
    """A queue service WITHOUT this patch (the esl-fixture lesson of 15 Oct)."""
    if os.path.exists(LIVE) and MARK not in _read(LIVE):
        return LIVE
    for path in sorted(glob.glob(LIVE + ".bak-targeted-*"), key=os.path.getmtime, reverse=True):
        if MARK not in _read(path):
            return path
    return None


BASE = base_file()


def _copy(name):
    dst = os.path.join(_WORK, name)
    os.makedirs(dst, exist_ok=True)
    shutil.copy(BASE, os.path.join(dst, "queue_agent_service.py"))
    shutil.copy(os.path.join(os.path.dirname(LIVE), "queue_exit.py"), os.path.join(dst, "queue_exit.py"))
    path = os.path.join(dst, "queue_agent_service.py")
    if DELIVERY_MARK not in _read(path):
        out = subprocess.run([sys.executable, DELIVERY, path, "--apply"], capture_output=True, text=True)
        assert out.returncode == 0, out.stdout + out.stderr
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


def agent(ext, status="Available", state="Waiting", **extra):
    row = {
        "queue_uuid": QUEUE_ID, "name": login(ext),
        "contact": "user/%s_web@%s" % (ext, DOMAIN), "status": status, "state": state,
        "max_no_answer": 3, "wrap_up_time": 0, "last_bridge_end": 0, "last_status_change": NOW - 60,
        "no_answer_count": 0, "user_detail": {"extension": ext, "user_uuid": USERS.get(ext, "u-" + ext),
                                              "name": {"8706": "Neel Sahani", "1000": "hamza user"}.get(ext, "Agent " + ext)},
    }
    row.update(extra)
    return row


def tiers_of(*exts):
    return {login(e): {"level": i, "position": 0, "state": "Ready"} for i, e in enumerate(exts)}


def queue_row(kind="CAMPAIGN"):
    return {"_id": QUEUE_ID, "name": "Test Progressive Campaign 3", "extension": "4414", "domain": DOMAIN,
            "type": kind, "settings": {"ring_strategy": {"label": "Ring All", "value": "ring-all"}}}


class Fakes:
    """The switch's channel variables, the dialer's holds and the roster."""

    def __init__(self):
        self.vars = {}          # call_uuid -> {var: value}
        self.holds = {}         # login -> hold doc (live and lapsed)
        self.roster = {USERS["8706"], USERS["1000"]}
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
        if query.get("campaignDetail.campaignId") != CAMPAIGN_ID:
            return []
        return [{"userDetail": [{"user_uuid": u} for u in sorted(self.roster)]}]

    def live_holds(self, now=None):
        now = NOW if now is None else now
        return {name: dict(doc, _id=name) for name, doc in self.holds.items() if doc.get("expires_at", 0) > now}

    def lead(self, call_uuid, cid, held_for, kind="PROGRESSIVE"):
        self.vars[call_uuid] = {"sip_h_X-cid": cid, "sip_h_X-CampaignType": kind,
                                "sip_h_X-CampaignUuid": CAMPAIGN_ID}
        if held_for:
            self.holds[login(held_for)] = {"call_id": cid, "queue_id": QUEUE_ID, "campaign_id": CAMPAIGN_ID,
                                           "extension": held_for, "agent_name": {"8706": "Neel Sahani", "1000": "hamza user"}.get(held_for, ""),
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
    with mod._calls_lock:
        mod._calls.clear()
    if hasattr(mod, "_campaign_rosters"):
        with mod._campaign_rosters_lock:
            mod._campaign_rosters.clear()
    with mod._ringing_lock:
        mod._ringing.clear()
    return mod


def names(agents):
    return [r["name"].split("@")[0] for r in agents]


@unittest.skipUnless(BASE, "no unpatched queue_agent_service.py (live file or .bak-targeted-* backup)")
class TargetedDelivery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = _copy("patched")
        out = subprocess.run([sys.executable, PATCHER, path, "--apply"], capture_output=True, text=True)
        assert out.returncode == 0, out.stdout + out.stderr
        cls.Q = _load(path, "qas_targeted")
        cls.O = _load(_copy("before"), "qas_before")

    def setUp(self):
        self.fakes = Fakes()
        wire(self.Q, self.fakes)
        wire(self.O, self.fakes)
        self.rows = [agent("8706"), agent("1000")]
        self.tiers = tiers_of("8706", "1000")

    def poll(self, call_uuid, waited=0, rows=None, tried=(), mod=None, now=NOW, query=None):
        mod = mod or self.Q
        entry = mod.call_memory(call_uuid, now - waited)
        with mod._calls_lock:
            entry["last_seen"] = now
            entry["queue"] = QUEUE_ID
        decision = mod.plan_for(queue_row(), rows or self.rows, self.tiers, "ring-all", waited, tried, now)
        mod.campaign_targeted(queue_row(), rows or self.rows, self.tiers, decision, call_uuid, entry,
                              query or {}, waited, tried, now)
        return decision

    # -- 15 Oct, as it was -------------------------------------------------
    def test_15_oct_before_the_lead_for_8706_rang_both_agents(self):
        self.fakes.lead(*LEAD_8706, held_for="8706")
        self.fakes.lead(*LEAD_1000, held_for="1000")
        plan = self.O.plan_for(queue_row(), self.rows, self.tiers, "ring-all", 0, (), NOW)
        self.assertEqual(sorted(names(plan["agents"])), ["1000", "8706"])
        self.assertTrue(plan["rings_together"])

    # -- 15 Oct, with this patch -------------------------------------------
    def test_15_oct_each_lead_rings_only_its_own_agent(self):
        self.fakes.lead(*LEAD_8706, held_for="8706")
        self.fakes.lead(*LEAD_1000, held_for="1000")
        first = self.poll(LEAD_8706[0])
        self.assertEqual(names(first["agents"]), ["8706"])
        self.assertFalse(first["rings_together"])
        self.assertIn("Neel Sahani (ext 8706)", first["reason"])
        second = self.poll(LEAD_1000[0])
        self.assertEqual(names(second["agents"]), ["1000"])

    def test_the_link_is_read_once_and_survives_the_hold(self):
        self.fakes.lead(*LEAD_8706, held_for="8706")
        self.poll(LEAD_8706[0])
        asked = len(self.fakes.esl_calls)
        # The dialer releases or the hold lapses: the caller still waits for 8706.
        self.fakes.holds.clear()
        again = self.poll(LEAD_8706[0], waited=2)
        self.assertEqual(names(again["agents"]), ["8706"])
        self.assertEqual(len(self.fakes.esl_calls), asked)

    def test_target_briefly_busy_waits_then_falls_back_to_one_free_joined_agent(self):
        self.fakes.roster.add(USERS["2000"])
        self.fakes.lead(*LEAD_8706, held_for="8706")
        rows = [agent("8706", status="In a queue call", state="In a queue call"), agent("1000"), agent("2000")]
        self.tiers = tiers_of("8706", "1000", "2000")
        self.fakes.lead(*LEAD_1000, held_for="1000")  # 1000 has a lead of their own in flight
        early = self.poll(LEAD_8706[0], waited=2, rows=rows)
        self.assertEqual(names(early["agents"]), [])
        self.assertIn("Waiting for Neel Sahani (ext 8706)", early["reason"])
        late = self.poll(LEAD_8706[0], waited=10, rows=rows)
        self.assertEqual(names(late["agents"]), ["2000"])
        self.assertIn("instead", late["reason"])

    def test_target_gone_falls_back_at_once(self):
        self.fakes.roster.add(USERS["2000"])
        self.fakes.lead(*LEAD_8706, held_for="8706")
        rows = [agent("8706", status="Logged Out", state="Logged Out"), agent("1000"), agent("2000")]
        self.tiers = tiers_of("8706", "1000", "2000")
        got = self.poll(LEAD_8706[0], waited=0, rows=rows)
        self.assertEqual(len(got["agents"]), 1)

    def test_fallback_never_rings_somebody_who_has_not_joined(self):
        self.fakes.lead(*LEAD_8706, held_for="8706")
        rows = [agent("8706", status="Logged Out", state="Logged Out"), agent("3000")]
        self.tiers = tiers_of("8706", "3000")
        got = self.poll(LEAD_8706[0], rows=rows)
        self.assertEqual(names(got["agents"]), [])

    def test_fallback_never_rings_an_agent_with_their_own_lead_in_flight(self):
        self.fakes.lead(*LEAD_8706, held_for="8706")
        self.fakes.lead(*LEAD_1000, held_for="1000")
        rows = [agent("8706", status="Logged Out", state="Logged Out"), agent("1000")]
        got = self.poll(LEAD_8706[0], rows=rows)
        self.assertEqual(names(got["agents"]), [])

    def test_a_target_that_did_not_answer_hands_over_to_the_next_agent(self):
        self.fakes.lead(*LEAD_8706, held_for="8706")
        got = self.poll(LEAD_8706[0], waited=31, tried={login("8706")})
        self.assertEqual(names(got["agents"]), ["1000"])

    def test_roster_unreadable_means_wait_for_the_target(self):
        self.fakes.roster_fails = True
        self.fakes.lead(*LEAD_8706, held_for="8706")
        rows = [agent("8706", status="Logged Out", state="Logged Out"), agent("1000")]
        got = self.poll(LEAD_8706[0], rows=rows)
        self.assertEqual(names(got["agents"]), [])
        self.assertIn("join list could not be read", got["reason"])

    def test_inbound_campaign_caller_rings_one_free_agent_without_a_lead(self):
        self.fakes.vars["aaaaaaaa-0000-0000-0000-000000000001"] = {}
        self.fakes.lead(*LEAD_1000, held_for="1000")
        self.fakes.roster = set()  # nobody joined: an inbound caller is not held to the dialer's roster
        got = self.poll("aaaaaaaa-0000-0000-0000-000000000001")
        self.assertEqual(names(got["agents"]), ["8706"])
        self.assertFalse(got["rings_together"])

    def test_switch_unreachable_rings_nobody_who_is_held(self):
        self.fakes.esl_down = True
        self.fakes.lead(*LEAD_8706, held_for="8706")
        self.fakes.lead(*LEAD_1000, held_for="1000")
        got = self.poll(LEAD_8706[0])
        self.assertEqual(names(got["agents"]), [])
        # ...and asks again next poll; once the switch answers, the target rings.
        self.fakes.esl_down = False
        got = self.poll(LEAD_8706[0], waited=1)
        self.assertEqual(names(got["agents"]), ["8706"])

    def test_a_bad_call_uuid_never_reaches_the_event_socket(self):
        self.poll("x\n\napi shutdown")
        self.assertEqual(self.fakes.esl_calls, [])

    def test_an_ordinary_queue_is_untouched(self):
        decision = self.Q.plan_for(queue_row("INBOUND"), self.rows, {}, "ring-all", 0, (), NOW)
        before = (names(decision["agents"]), decision["rings_together"])
        entry = self.Q.call_memory("bbbbbbbb-0000-0000-0000-000000000002", NOW)
        self.Q.campaign_targeted(queue_row("INBOUND"), self.rows, {}, decision, "bbbbbbbb-0000-0000-0000-000000000002",
                                 entry, {}, 0, (), NOW)
        self.assertEqual((names(decision["agents"]), decision["rings_together"]), before)
        self.assertEqual(sorted(before[0]), ["1000", "8706"])

    def test_http_two_leads_two_agents_and_no_priority_steal(self):
        """The whole path the switch takes: GET .../agents?call_uuid=..."""
        self.fakes.lead(*LEAD_8706, held_for="8706")
        self.fakes.lead(*LEAD_1000, held_for="1000")
        self.Q.cached_queue_agents = lambda key, loader, now=None: (self.rows, self.tiers, queue_row())
        server = self.Q.ThreadingHTTPServer(("127.0.0.1", 0), self.Q.QueueAgentHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            port = server.server_address[1]

            def ask(call_uuid):
                url = ("http://127.0.0.1:%d/api/callcenter/queues/%s/agents?strategy=ring-all&call_uuid=%s&call_timeout=30"
                       % (port, QUEUE_ID, call_uuid))
                with urllib.request.urlopen(url, timeout=5) as res:
                    return json.loads(res.read())

            a = ask(LEAD_8706[0])
            b = ask(LEAD_1000[0])  # waited less than the first caller: the priority check runs
            self.assertEqual([x["name"].split("@")[0] for x in a["agents"]], ["8706"])
            self.assertEqual([x["name"].split("@")[0] for x in b["agents"]], ["1000"])
            self.assertFalse(a["rings_together"])
        finally:
            server.shutdown()
            server.server_close()


@unittest.skipUnless(BASE, "needs an unpatched queue_agent_service.py")
class PatcherRoundTrip(unittest.TestCase):
    def test_apply_then_revert_is_byte_identical(self):
        path = _copy("roundtrip")
        before = _read(path, "rb")
        for mode in ("--check", "--apply", "--apply", "--revert", "--revert"):
            out = subprocess.run([sys.executable, PATCHER, path, mode], capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, mode + ": " + out.stdout + out.stderr)
        self.assertEqual(_read(path, "rb"), before)

    def test_delivery_rollback_still_works_underneath(self):
        """Either part can be taken out first; neither edit touches the other's text."""
        path = _copy("both")
        subprocess.run([sys.executable, PATCHER, path, "--apply"], check=True, capture_output=True)
        out = subprocess.run([sys.executable, DELIVERY, path, "--revert"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout)
        text = _read(path)
        self.assertIn(MARK, text)
        self.assertNotIn(DELIVERY_MARK, text)
        out = subprocess.run([sys.executable, PATCHER, path, "--revert"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout)
        self.assertNotIn(MARK, _read(path))

    def test_a_different_file_is_refused(self):
        path = _copy("other")
        text = _read(path).replace('    agents = plan.get("agents") or []\n', '    agents = plan.get("agents")  or []\n', 1)
        with open(path, "w") as fh:
            fh.write(text)
        out = subprocess.run([sys.executable, PATCHER, path, "--apply"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 1)
        self.assertIn("STOPPING", out.stdout)
        self.assertNotIn(MARK, _read(path))


def tearDownModule():
    shutil.rmtree(_WORK, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
