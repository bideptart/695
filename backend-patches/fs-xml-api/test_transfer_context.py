"""A transferred call is routed, and survives a target who does not answer.

Every case here is a way the estate has actually dropped a live call: an
unanswered dialplan context, an empty tail after a bridge that failed with
USER_NOT_REGISTERED, and an inbound leg whose username is a phone number that
belongs to no tenant.

The control cases matter as much as the rest: an ordinary internal call, an
outbound call and an unknown extension must come out exactly as they do today.
"""

import importlib.util
import sys
import types
import unittest

if "pymysql" not in sys.modules:
    stub = types.ModuleType("pymysql")
    stub.cursors = types.ModuleType("pymysql.cursors")
    stub.cursors.DictCursor = object
    sys.modules["pymysql"] = stub
    sys.modules["pymysql.cursors"] = stub.cursors

# Loaded through the shared loader, which stubs whatever the live service imports
# that is not beside it. See _target_loader.py for why: on 21 Sep 2026 nine of the
# twelve tests here died on import against today's service, patched or not.
from _target_loader import load_target

dps = load_target(sys.argv[1] if len(sys.argv) > 1 else "dialplan_service.py")

DOMAIN = "1787400463485.mycountrymobile.com"
AGENT = {"uuid": "agent-uuid", "extension": "7242", "name": "John Doe",
         "caller_id": "+12135103420", "company_uuid": "co-uuid", "site_uuid": None}


def params(dest, context="xfer", **extra):
    p = {"Caller-Context": context,
         "Hunt-Destination-Number": dest,
         "Caller-Destination-Number": dest}
    p.update(extra)
    return p


def stub_everything(target_exists=True, person=None):
    """The company and person reads, replaced. Only the routing is under test;
    the SQL those helpers run has its own suites."""
    dps.lookup_user_by_extension = lambda domain, ext: (
        {"uuid": "t", "extension": ext, "company_uuid": "co-uuid"} if target_exists else None)
    dps.company_ring_seconds = lambda db, co, fallback=30: 30
    dps.company_recording_policy = lambda db: "off"
    dps.company_on_demand_enabled = lambda db: False
    dps.get_caller_did = lambda co: "+12135103420"
    dps.person_greeting_actions = lambda co, ext: []
    dps.person_record = lambda co, ext: person
    dps.get_calling_rules = lambda db, co, user: {}
    dps.get_outbound_provider = lambda: {
        "uuid": "p", "name": "Provider", "host_ip_outbound": "38.147.130.91"}
    dps.format_outbound_number = lambda dest, provider: "77701" + dest.lstrip("+")
    dps.site_caller_id_rule = lambda site, co: None
    dps.site_caller_id_actions = lambda rule, cid, co: ([], cid)


def apps(xml):
    """The applications in the order the switch will run them."""
    out = []
    for line in xml.splitlines():
        line = line.strip()
        if line.startswith('<action application="'):
            app = line.split('"')[1]
            data = line.split('data="', 1)[1].rsplit('"', 1)[0]
            out.append((app, data))
    return out


class WhoPressedTransfer(unittest.TestCase):
    def test_the_header_the_switch_actually_sends(self):
        self.assertEqual(
            dps.referring_party({"variable_sip_h_Referred-By":
                                 "<sip:1000_web@%s>" % DOMAIN}),
            ("1000", DOMAIN))

    def test_a_display_name_and_parameters_do_not_confuse_it(self):
        self.assertEqual(
            dps.referring_party({"variable_sip_h_Referred-By":
                                 '"John Doe" <sips:7242_mobile@%s;user=phone>' % DOMAIN}),
            ("7242", DOMAIN))

    def test_nothing_to_read_is_not_a_crash(self):
        for raw in ("", "   ", "garbage", "<sip:novoiceathost>", None):
            self.assertEqual(dps.referring_party({"variable_sip_h_Referred-By": raw} if raw
                                                 is not None else {}), ("", ""))


class NothingElseChanges(unittest.TestCase):
    """The control. An ordinary call must not notice this patch exists."""

    def setUp(self):
        stub_everything()

    def test_an_internal_call_is_untouched(self):
        got = apps(dps.build_user_dialplan(params("1000", context="internal"), AGENT, DOMAIN))
        self.assertEqual(got[-1][0], "bridge")
        self.assertNotIn("hangup_after_bridge=true", [d for _a, d in got])

    def test_an_outbound_call_is_untouched(self):
        got = apps(dps.build_user_dialplan(params("+12568081009", context="internal"),
                                           AGENT, DOMAIN))
        self.assertEqual(got[-1][0], "bridge")
        self.assertIn("38.147.130.91", got[-1][1])

    def test_a_short_number_matching_nobody_is_still_refused(self):
        stub_everything(target_exists=False)
        for context in ("internal", "xfer"):
            got = apps(dps.build_user_dialplan(params("3697", context=context), AGENT, DOMAIN,
                                               transfer=(context == "xfer")))
            self.assertEqual(got[-1], ("hangup", "NO_ROUTE_DESTINATION"), context)


class ATransferedCallerHasSomewhereToLand(unittest.TestCase):
    def setUp(self):
        stub_everything()

    def test_the_bridge_is_not_the_last_thing_that_happens(self):
        got = apps(dps.build_user_dialplan(params("1000"), AGENT, DOMAIN, transfer=True))
        bridge = [i for i, (app, _d) in enumerate(got) if app == "bridge"][0]
        self.assertLess(bridge, len(got) - 1,
                        "nothing after the bridge - USER_NOT_REGISTERED hangs up the caller")

    def test_no_rule_of_their_own_means_their_voicemail(self):
        got = apps(dps.build_user_dialplan(params("1000"), AGENT, DOMAIN, transfer=True))
        self.assertIn(("set", "vm_target_extension=1000"), got)
        self.assertEqual(got[-1][0], "lua")
        self.assertTrue(got[-1][1].endswith("save-voicemail.lua"))

    def test_their_own_after_ring_rule_wins(self):
        stub_everything(person={"call_forwarding": {"incoming_calls": {
            "failure_action": {"enabled": True, "type": "EXTENSION", "value": "2000"}}}})
        got = apps(dps.build_user_dialplan(params("1000"), AGENT, DOMAIN, transfer=True))
        self.assertEqual(got[-1], ("bridge", "user/2000_web@%s,user/2000@%s" % (DOMAIN, DOMAIN)))

    def test_their_hang_up_rule_does_not_drop_a_transferred_caller(self):
        # Every person on the 695 box had failure_action = HANGUP saved. That
        # is a fine choice for your own unanswered calls and a terrible one for
        # a customer handed to you mid-conversation, so the transfer path
        # reads it as "no usable rule" and uses voicemail.
        stub_everything(person={"call_forwarding": {"incoming_calls": {
            "failure_action": {"enabled": True, "type": "HANGUP"}}}})
        got = apps(dps.build_user_dialplan(params("1000"), AGENT, DOMAIN, transfer=True))
        self.assertNotEqual(got[-1][0], "hangup")
        self.assertIn(("set", "vm_target_extension=1000"), got)

    def test_a_direct_call_still_honours_a_hang_up_rule(self):
        # The control for the case above: nothing about the ordinary inbound
        # path changes, so person_after_ring_actions must still be able to
        # produce a hangup when something else asks it to.
        self.assertEqual(
            dps.person_after_ring_actions({"type": "HANGUP", "value": "HANGUP"},
                                          "1000", DOMAIN, "co-uuid"),
            [{"application": "hangup", "data": "NORMAL_CLEARING"}])

    def test_a_connected_transfer_still_ends_when_they_hang_up(self):
        got = apps(dps.build_user_dialplan(params("1000"), AGENT, DOMAIN, transfer=True))
        data = [d for _a, d in got]
        self.assertIn("hangup_after_bridge=true", data)
        self.assertIn("continue_on_fail=true", data)
        self.assertLess(data.index("hangup_after_bridge=true"),
                        [i for i, (app, _d) in enumerate(got) if app == "bridge"][0])

    def test_a_person_read_that_blows_up_leaves_the_call_as_today(self):
        def explode(*_a, **_k):
            raise RuntimeError("db down")
        stub_everything()
        dps.person_record = explode
        got = apps(dps.build_user_dialplan(params("1000"), AGENT, DOMAIN, transfer=True))
        self.assertEqual(got[-1][0], "bridge")

    def test_the_context_asked_for_is_the_context_answered(self):
        xml = dps.build_user_dialplan(params("1000"), AGENT, DOMAIN, transfer=True)
        self.assertIn('<context name="xfer">', xml)


class TheDispatchAnswersForTheTransferContext(unittest.TestCase):
    """do_POST without a socket: the routing decision is the part that matters."""

    def setUp(self):
        stub_everything()
        self.seen = {}

        def lookup_user(domain, username):
            if domain == DOMAIN and dps.strip_suffix(username) in ("7242", "1000"):
                return dict(AGENT, extension=dps.strip_suffix(username))
            return None

        dps.lookup_user = lookup_user
        real = dps.build_user_dialplan

        def spy(p, user, domain, transfer=False):
            self.seen = {"user": user["extension"], "domain": domain, "transfer": transfer}
            return real(p, user, domain, transfer)

        dps.build_user_dialplan = spy

    def route(self, p):
        handler = dps.DialplanHandler.__new__(dps.DialplanHandler)
        body = "&".join("%s=%s" % (k, v) for k, v in p.items())
        sent = {}
        handler.headers = {"Content-Length": str(len(body))}
        handler.path = "/v1/dialplan"
        handler.rfile = types.SimpleNamespace(read=lambda n: body.encode())
        handler.wfile = types.SimpleNamespace(write=lambda b: sent.setdefault("body", b))
        handler.send_response = lambda *a: None
        handler.send_header = lambda *a: None
        handler.end_headers = lambda: None
        handler.do_POST()
        return sent["body"].decode()

    def test_an_outbound_call_transferred_by_its_own_agent(self):
        xml = self.route(params("1000", **{"Caller-Username": "7242_web",
                                           "variable_sip_h_X-Domain": DOMAIN}))
        self.assertEqual(self.seen, {"user": "7242", "domain": DOMAIN, "transfer": True})
        self.assertNotIn("not found", xml)

    def test_an_inbound_caller_whose_username_is_a_phone_number(self):
        # The leg being moved is the customer's. Only Referred-By names the
        # company, and this is the case that still dropped calls after the
        # first fix went out.
        xml = self.route(params("1000", **{
            "Caller-Username": "+12135103420",
            "variable_sip_h_Referred-By": "<sip:7242_web@%s>" % DOMAIN}))
        self.assertEqual(self.seen, {"user": "7242", "domain": DOMAIN, "transfer": True})
        self.assertIn('<context name="xfer">', xml)

    def test_an_unroutable_transfer_says_so_rather_than_pretending(self):
        xml = self.route(params("1000", **{"Caller-Username": "+12135103420"}))
        self.assertEqual(self.seen, {})
        self.assertIn("not found", xml)

    def test_an_ordinary_internal_lookup_is_not_marked_a_transfer(self):
        self.route(params("1000", context="internal", **{
            "Caller-Username": "7242_web", "variable_sip_h_X-Domain": DOMAIN}))
        self.assertEqual(self.seen["transfer"], False)


if __name__ == "__main__":
    unittest.main(argv=[sys.argv[0]], verbosity=2)
