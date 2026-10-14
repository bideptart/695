#!/usr/bin/env python3
"""MCM_CAMPAIGN_DELIVERY_V1 - queue-agent-service rules on a patched COPY of
the live file. No database and no switch: the roster loader, the switch's
channel list and the dialer holds are replaced by fakes.

    python3 -m unittest server/services-104/campaign-delivery/test/test_queue_service.py

QAS_FILE names the file to copy (default: the production one, read only).
"""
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
PATCHER = os.path.join(HERE, "..", "patch_queue_service.py")
LIVE = os.environ.get("QAS_FILE", "/opt/queue-agent-service/queue_agent_service.py")
MARK = "MCM_CAMPAIGN_DELIVERY_V1"
DOMAIN = "1788355756574.mycountrymobile.com"
QUEUE_ID = "6acf81c965cc48dbac6f0a63"
NOW = 1791984186  # 14 Oct 2026 13:23:06 UTC, the first lead dialled for 1000

_WORK = tempfile.mkdtemp(prefix="mcm-qas-test-")


def _read(path, mode="r"):
    with open(path, mode) as fh:
        return fh.read()


def _write(path, text):
    with open(path, "w") as fh:
        fh.write(text)


def _copy(name):
    src_dir = os.path.dirname(LIVE)
    dst = os.path.join(_WORK, name)
    os.makedirs(dst, exist_ok=True)
    shutil.copy(LIVE, os.path.join(dst, "queue_agent_service.py"))
    shutil.copy(os.path.join(src_dir, "queue_exit.py"), os.path.join(dst, "queue_exit.py"))
    return os.path.join(dst, "queue_agent_service.py")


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


def _patched_path():
    path = _copy("patched")
    if MARK not in _read(path):
        out = subprocess.run([sys.executable, PATCHER, path, "--apply"], capture_output=True, text=True)
        assert out.returncode == 0, out.stdout + out.stderr
    return path


HAVE_LIVE = os.path.exists(LIVE)
ORIGINAL_HAS_MARK = HAVE_LIVE and MARK in _read(LIVE)


def _quiet(mod):
    mod.log = lambda *a, **k: None
    # The switch shows nobody on a call and the dialer holds nobody, unless a test says so.
    mod.busy_agent_names = lambda now=None: set()
    mod.held_agent_names = lambda now=None: {}
    return mod


def agent(ext, status="Available", state="Waiting", **extra):
    row = {
        "queue_uuid": QUEUE_ID, "name": "%s@%s" % (ext, DOMAIN),
        "contact": "user/%s_web@%s" % (ext, DOMAIN), "status": status, "state": state,
        "max_no_answer": 3, "wrap_up_time": 0, "last_bridge_end": 0, "last_status_change": NOW - 60,
        "no_answer_count": 0, "user_detail": {"extension": ext},
    }
    row.update(extra)
    return row


def tiers_of(*exts):
    # What CampaignRepository writes: level = the member's index.
    return {"%s@%s" % (e, DOMAIN): {"level": i, "position": 0, "state": "Ready"} for i, e in enumerate(exts)}


def queue_row(kind="CAMPAIGN"):
    return {"_id": QUEUE_ID, "name": "Test Progressive Campaign", "extension": "3078", "domain": DOMAIN,
            "type": kind, "settings": {"ring_strategy": {"label": "Ring All", "value": "ring-all"}}}


@unittest.skipUnless(HAVE_LIVE, "no queue_agent_service.py here")
class QueueDelivery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.Q = _quiet(_load(_patched_path(), "qas_patched"))
        cls.O = None if ORIGINAL_HAS_MARK else _quiet(_load(_copy("original"), "qas_original"))

    def names(self, plan):
        return [r["name"].split("@")[0] for r in plan["agents"]]

    def test_14_oct_as_it_is_today_the_second_member_waits_a_round(self):
        if self.O is None:
            self.skipTest("the live file is already patched")
        rows = [agent("8706"), agent("1000")]
        plan = self.O.plan_for(queue_row(), rows, tiers_of("8706", "1000"), "ring-all", 0, (), NOW)
        self.assertEqual(self.names(plan), ["8706"])
        self.assertIn("Round 1 of 2", plan["reason"])
        # 8706 on a call: the lead dialled for 1000 rings nobody.
        rows = [agent("8706", status="In a queue call", state="In a queue call"), agent("1000")]
        plan = self.O.plan_for(queue_row(), rows, tiers_of("8706", "1000"), "ring-all", 3, (), NOW)
        self.assertEqual(self.names(plan), [])
        self.assertEqual(plan["reason"], "Nobody can take it right now - 1 on a call.")

    def test_campaign_queue_rings_every_member_in_the_first_ring(self):
        rows = [agent("8706"), agent("1000")]
        plan = self.Q.plan_for(queue_row(), rows, tiers_of("8706", "1000"), "ring-all", 0, (), NOW)
        self.assertEqual(sorted(self.names(plan)), ["1000", "8706"])
        self.assertEqual(plan["steps"], 1)

    def test_14_oct_lead_for_1000_rings_1000_while_8706_is_on_a_call(self):
        rows = [agent("8706", status="In a queue call", state="In a queue call"), agent("1000")]
        plan = self.Q.plan_for(queue_row(), rows, tiers_of("8706", "1000"), "ring-all", 0, (), NOW)
        self.assertEqual(self.names(plan), ["1000"])

    def test_14_oct_8706_on_a_break_still_rings_1000(self):
        rows = [agent("8706", status="On Break", state="Idle"), agent("1000")]
        plan = self.Q.plan_for(queue_row(), rows, tiers_of("8706", "1000"), "ring-all", 0, (), NOW)
        self.assertEqual(self.names(plan), ["1000"])

    def test_an_ordinary_queue_still_widens_by_tier(self):
        rows = [agent("8706"), agent("1000")]
        plan = self.Q.plan_for(queue_row("INBOUND"), rows, tiers_of("8706", "1000"), "ring-all", 0, (), NOW)
        self.assertEqual(self.names(plan), ["8706"])
        plan = self.Q.plan_for(queue_row(None), rows, tiers_of("8706", "1000"), "ring-all", 0, (), NOW)
        self.assertEqual(self.names(plan), ["8706"])

    def test_one_at_a_time_keeps_the_member_order(self):
        rows = [agent("1000"), agent("8706"), agent("2000")]
        tiers = tiers_of("8706", "1000", "2000")
        plan = self.Q.plan_for(queue_row(), rows, tiers, "top-down", 0, (), NOW)
        self.assertEqual(self.names(plan), ["8706", "1000", "2000"])

    def test_deliverable_view_says_who_and_why_not(self):
        rows = [agent("8706", status="In a queue call", state="In a queue call"), agent("1000"),
                agent("2000", status="On Break"), agent("3000", contact=""),
                agent("4000", no_answer_count=3, last_status_change=NOW - 10)]
        self.Q.cached_queue_agents = lambda key, loader, now=None: (rows, tiers_of("8706", "1000", "2000", "3000", "4000"), queue_row())
        view = self.Q.deliverable_view(QUEUE_ID, NOW)
        got = {a["name"].split("@")[0]: (a["deliverable"], a["why"]) for a in view["agents"]}
        self.assertTrue(view["found"])
        self.assertEqual(got["1000"], (True, ""))
        self.assertEqual(got["8706"], (False, "on-a-call"))
        self.assertEqual(got["2000"], (False, "busy"))
        self.assertEqual(got["3000"], (False, "no-contact"))
        self.assertEqual(got["4000"], (False, "missed-calls"))

    def test_deliverable_view_a_held_agent_is_deliverable_to_its_own_queue_only(self):
        rows = [agent("1000")]
        self.Q.cached_queue_agents = lambda key, loader, now=None: (rows, {}, queue_row())
        self.Q.held_agent_names = lambda now=None: {"1000@" + DOMAIN: {"queue_id": QUEUE_ID, "expires_at": NOW + 30}}
        try:
            mine = self.Q.deliverable_view(QUEUE_ID, NOW)["agents"][0]
            self.assertEqual((mine["deliverable"], mine["state"]), (True, "available"))
            self.Q.held_agent_names = lambda now=None: {"1000@" + DOMAIN: {"queue_id": "another", "expires_at": NOW + 30}}
            other = self.Q.deliverable_view(QUEUE_ID, NOW)["agents"][0]
            self.assertEqual((other["deliverable"], other["why"]), (False, "reserved"))
        finally:
            self.Q.held_agent_names = lambda now=None: {}

    def test_deliverable_view_unknown_queue(self):
        self.Q.cached_queue_agents = lambda key, loader, now=None: ([], {}, {})
        view = self.Q.deliverable_view("nope", NOW)
        self.assertEqual((view["found"], view["agents"]), (False, []))

    def test_http_route_answers_get_deliverable(self):
        rows = [agent("8706"), agent("1000")]
        self.Q.cached_queue_agents = lambda key, loader, now=None: (rows, tiers_of("8706", "1000"), queue_row())
        server = self.Q.ThreadingHTTPServer(("127.0.0.1", 0), self.Q.QueueAgentHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            port = server.server_address[1]
            with urllib.request.urlopen("http://127.0.0.1:%d/api/callcenter/queues/%s/deliverable" % (port, QUEUE_ID), timeout=5) as res:
                body = json.loads(res.read())
            self.assertEqual(sorted(a["name"].split("@")[0] for a in body["agents"] if a["deliverable"]), ["1000", "8706"])
            self.assertEqual(body["mark"], MARK)
        finally:
            server.shutdown()
            server.server_close()


@unittest.skipUnless(HAVE_LIVE and not ORIGINAL_HAS_MARK, "needs an unpatched queue_agent_service.py")
class PatcherRoundTrip(unittest.TestCase):
    def test_apply_then_revert_is_byte_identical(self):
        path = _copy("roundtrip")
        before = _read(path, "rb")
        for mode in ("--check", "--apply", "--apply", "--revert", "--revert"):
            out = subprocess.run([sys.executable, PATCHER, path, mode], capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, mode + ": " + out.stdout + out.stderr)
        self.assertEqual(_read(path, "rb"), before)

    def test_a_different_file_is_refused(self):
        path = _copy("other")
        text = _read(path).replace("    return decide_ring(\n", "    return  decide_ring(\n", 1)
        _write(path, text)
        out = subprocess.run([sys.executable, PATCHER, path, "--apply"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 1)
        self.assertIn("STOPPING", out.stdout)
        self.assertNotIn(MARK, _read(path))


def tearDownModule():
    shutil.rmtree(_WORK, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
