import unittest
from person_endpoints import person_endpoints, render_bridge, describe, outside_number, MODE_ALL, MODE_ORDER

D = "1785851118409.mycountrymobile.com"
TODAY = "[suppress_cng=true]user/1000_web@%s,[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional]user/1000@%s" % (D, D)


def fwd(rows=None, mode="simultaneously"):
    return {"incoming_calls": {"type": mode, "device_options": rows}}


def row(kind, on=True, seconds=30, ext="1000"):
    return {"type": kind, "status": on, "value": ext, "timeout": str(seconds), "name": "Anu"}


class DefaultBehaviour(unittest.TestCase):
    def test_nothing_stored_is_todays_bridge(self):
        for stored in (None, {}, {"incoming_calls": {}}, {"incoming_calls": {"device_options": []}}, "garbage", 42):
            plan = person_endpoints(stored, "1000", 30)
            self.assertEqual(plan["source"], "default")
            self.assertEqual(plan["ring_seconds"], 30)
            self.assertEqual(render_bridge(plan, "1000", D), TODAY)

    def test_only_colleague_rows_is_default(self):
        plan = person_endpoints(fwd([row("web", ext="2001")]), "1000", 30)
        self.assertEqual(plan["source"], "default")
        self.assertEqual(render_bridge(plan, "1000", D), TODAY)

    def test_default_rows_from_the_screen_render_todays_bridge(self):
        # web on at 30, mobile and pstn on (not dialled yet): same bridge as today
        plan = person_endpoints(fwd([row("web"), row("mobile"), row("pstn")]), "1000", 30)
        self.assertEqual(plan["source"], "rows")
        self.assertEqual(render_bridge(plan, "1000", D), TODAY)
        self.assertEqual(plan["skipped"], ["mobile", "pstn (no number)"])


class HandsetLogins(unittest.TestCase):
    """The shared desk leg becomes one leg per handset login (9 Sep 2026)."""
    DESK = "[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional]user/%s@" + D
    WEB = "[suppress_cng=true]user/1000_web@" + D

    def test_default_plan_dials_every_handset(self):
        plan = person_endpoints(None, "1000", 30)
        self.assertEqual(render_bridge(plan, "1000", D, logins=["1000_p1", "1000_p2"]),
                         ",".join([self.WEB, self.DESK % "1000_p1", self.DESK % "1000_p2"]))

    def test_no_logins_known_is_todays_bridge(self):
        plan = person_endpoints(None, "1000", 30)
        for logins in (None, [], ["", None]):
            self.assertEqual(render_bridge(plan, "1000", D, logins=logins), TODAY)

    def test_shared_desk_row_expands_and_keeps_its_time(self):
        plan = person_endpoints(fwd([row("web", seconds=30), row("desk", seconds=20)]), "1000", 60)
        self.assertEqual(render_bridge(plan, "1000", D, logins=["1000_p1", "1000_p2"]),
                         ",".join([self.WEB,
                                   "[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional,leg_timeout=20]user/1000_p1@%s" % D,
                                   "[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional,leg_timeout=20]user/1000_p2@%s" % D]))

    def test_rows_with_their_own_login_are_not_expanded(self):
        rows = [row("web"), dict(row("desk", on=False), login="1000_p1"), dict(row("desk"), login="1000_p2")]
        plan = person_endpoints(fwd(rows), "1000", 30)
        self.assertEqual(render_bridge(plan, "1000", D, logins=["1000_p1", "1000_p2", "1000_p3"]),
                         ",".join([self.WEB, self.DESK % "1000_p2"]))

    def test_in_order_expands_each_handset_with_the_leg_time(self):
        plan = person_endpoints(fwd([row("web", seconds=10), row("desk", seconds=15)], mode="sequential"), "1000", 60)
        self.assertEqual(render_bridge(plan, "1000", D, logins=["1000_p1", "1000_p2"]),
                         "|".join(["[suppress_cng=true,leg_timeout=10]user/1000_web@%s" % D,
                                   "[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional,leg_timeout=15]user/1000_p1@%s" % D,
                                   "[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional,leg_timeout=15]user/1000_p2@%s" % D]))


class Switches(unittest.TestCase):
    def test_browser_off_still_rings_desk_phone(self):
        plan = person_endpoints(fwd([row("web", on=False)]), "1000", 30)
        self.assertEqual([l["kind"] for l in plan["legs"]], ["desk"])
        self.assertEqual(render_bridge(plan, "1000", D),
                         "[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional]user/1000@%s" % D)

    def test_desk_row_governs_when_present(self):
        plan = person_endpoints(fwd([row("web"), row("desk", on=False)]), "1000", 30)
        self.assertEqual([l["kind"] for l in plan["legs"]], ["web"])

    def test_everything_off_is_all_off(self):
        plan = person_endpoints(fwd([row("web", on=False), row("desk", on=False), row("mobile", on=False)]), "1000", 30)
        self.assertTrue(plan["all_off"])
        self.assertEqual(plan["legs"], [])
        self.assertEqual(render_bridge(plan, "1000", D), "")
        self.assertEqual(describe(plan), "all devices switched off")

    def test_mobile_only_rows_still_ring_the_two_real_devices(self):
        plan = person_endpoints(fwd([row("mobile")]), "1000", 30)
        self.assertEqual([l["kind"] for l in plan["legs"]], ["web", "desk"])


class SeveralDeskPhones(unittest.TestCase):
    def test_two_desk_rows_make_one_desk_leg_with_the_longest_time(self):
        plan = person_endpoints(fwd([row("web"), row("desk", seconds=15), row("desk", seconds=45)]), "1000", 60)
        self.assertEqual([(l["kind"], l["seconds"]) for l in plan["legs"]], [("web", 30), ("desk", 45)])
        self.assertEqual(render_bridge(plan, "1000", D).count("user/1000@"), 1)

    def test_only_switched_on_desk_rows_count(self):
        plan = person_endpoints(fwd([row("desk", on=False, seconds=45), row("web"), row("desk", seconds=15)]), "1000", 60)
        self.assertEqual([(l["kind"], l["seconds"]) for l in plan["legs"]], [("web", 30), ("desk", 15)])

    def test_all_desk_rows_off_means_no_desk_leg(self):
        plan = person_endpoints(fwd([row("web"), row("desk", on=False), row("desk", on=False)]), "1000", 60)
        self.assertEqual([l["kind"] for l in plan["legs"]], ["web"])

    def test_desk_row_before_web_keeps_its_place_in_order(self):
        plan = person_endpoints(fwd([row("desk", seconds=15), row("web", seconds=15)], mode="sequential"), "1000", 60)
        self.assertEqual([l["kind"] for l in plan["legs"]], ["desk", "web"])
        self.assertTrue(render_bridge(plan, "1000", D).startswith("[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional,leg_timeout=15]user/1000@"))


class OwnLogins(unittest.TestCase):
    def test_each_phone_with_a_login_is_its_own_leg(self):
        a = row("desk", seconds=15); a["login"] = "1000_p1"
        b = row("desk", seconds=45); b["login"] = "1000_p2"
        plan = person_endpoints(fwd([row("web"), a, b]), "1000", 60)
        self.assertEqual([(l["kind"], l.get("login")) for l in plan["legs"]], [("web", None), ("desk", "1000_p1"), ("desk", "1000_p2")])
        r = render_bridge(plan, "1000", D)
        self.assertIn("leg_timeout=15]user/1000_p1@", r)
        self.assertIn("]user/1000_p2@", r)  # 45 s is the call's own ceiling, so no leg_timeout
        self.assertNotIn("user/1000@", r)

    def test_one_phone_off_leaves_the_other_ringing(self):
        a = row("desk", on=False); a["login"] = "1000_p1"
        b = row("desk"); b["login"] = "1000_p2"
        plan = person_endpoints(fwd([row("web"), a, b]), "1000", 30)
        self.assertEqual([l.get("login") for l in plan["legs"]], [None, "1000_p2"])
        self.assertEqual(describe(plan), "rows all web:30s+desk(1000_p2):30s total=30s")

    def test_rows_without_login_keep_the_shared_leg(self):
        plan = person_endpoints(fwd([row("web"), row("desk", seconds=15), row("desk", seconds=45)]), "1000", 60)
        self.assertEqual(render_bridge(plan, "1000", D).count("user/1000@"), 1)


class Timing(unittest.TestCase):
    def test_all_at_once_lasts_as_long_as_the_longest_leg_within_company(self):
        plan = person_endpoints(fwd([row("web", seconds=15), row("desk", seconds=45)]), "1000", 30)
        self.assertEqual(plan["ring_seconds"], 30)
        # the shorter leg carries its own timer; the longer one is the ceiling
        self.assertIn("leg_timeout=15]user/1000_web", render_bridge(plan, "1000", D))
        self.assertIn("leg_timeout=45]user/1000@", render_bridge(plan, "1000", D))

    def test_in_order_adds_up_and_is_capped_by_the_company(self):
        plan = person_endpoints(fwd([row("web", seconds=15), row("desk", seconds=30)], mode="sequential"), "1000", 60)
        self.assertEqual(plan["mode"], MODE_ORDER)
        self.assertEqual(plan["ring_seconds"], 45)
        self.assertEqual(render_bridge(plan, "1000", D),
                         "[suppress_cng=true,leg_timeout=15]user/1000_web@%s|[suppress_cng=true,absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional,leg_timeout=30]user/1000@%s" % (D, D))
        capped = person_endpoints(fwd([row("web", seconds=30), row("desk", seconds=30)], mode="sequential"), "1000", 40)
        self.assertEqual(capped["ring_seconds"], 40)

    def test_desk_rides_with_the_browser_row_in_order(self):
        plan = person_endpoints(fwd([row("web", seconds=15)], mode="sequential"), "1000", 60)
        self.assertEqual([(l["kind"], l["seconds"]) for l in plan["legs"]], [("web", 15), ("desk", 15)])

    def test_bad_timeouts_fall_back_to_company(self):
        for bad in ("", None, "abc", "0", "999", "4", "121"):
            r = row("web"); r["timeout"] = bad
            plan = person_endpoints(fwd([r]), "1000", 25)
            self.assertEqual(plan["legs"][0]["seconds"], 25, bad)

    def test_company_ceiling_out_of_range_is_held(self):
        plan = person_endpoints(None, "1000", 999)
        self.assertEqual(plan["ring_seconds"], 120)


class OutsideNumber(unittest.TestCase):
    def ext(self, number, seconds):
        return "[leg_timeout=%d,group_confirm_key=1]sofia/external-carrier/77701%s@1.2.3.4" % (seconds, number)

    def test_number_cleaning(self):
        self.assertEqual(outside_number("+91 88308-68964"), "918830868964")
        self.assertEqual(outside_number("(212) 555 0100"), "2125550100")
        for bad in ("", None, "12345", "1234567890123456", "call me"):
            self.assertEqual(outside_number(bad), "", bad)

    def test_pstn_row_with_number_becomes_a_carrier_leg(self):
        r = row("pstn", seconds=25); r["number"] = "+918830868964"
        plan = person_endpoints(fwd([row("web"), r]), "1000", 30)
        self.assertEqual([l["kind"] for l in plan["legs"]], ["web", "desk", "pstn"])
        self.assertEqual(plan["legs"][2]["number"], "918830868964")
        self.assertEqual(plan["skipped"], [])
        rendered = render_bridge(plan, "1000", D, external=self.ext)
        # 25 s of ringing plus 12 s to hear the prompt and press 1
        self.assertTrue(rendered.endswith(",[leg_timeout=37,group_confirm_key=1]sofia/external-carrier/77701918830868964@1.2.3.4"))
        self.assertEqual(plan["ring_seconds"], 37)
        self.assertEqual(describe(plan), "rows all web:30s+desk:30s+pstn(8964):25s total=37s")

    def test_pstn_row_without_number_is_skipped(self):
        plan = person_endpoints(fwd([row("web"), row("pstn")]), "1000", 30)
        self.assertEqual([l["kind"] for l in plan["legs"]], ["web", "desk"])
        self.assertEqual(plan["skipped"], ["pstn (no number)"])

    def test_pstn_leg_left_out_without_a_renderer(self):
        r = row("pstn"); r["number"] = "2125550100"
        plan = person_endpoints(fwd([row("web"), r]), "1000", 30)
        # the phones keep their own 30 s while the call's total is 42 for the outside leg
        expected = TODAY.replace("[suppress_cng=true]", "[suppress_cng=true,leg_timeout=30]").replace(
            "rtp_secure_media=optional]", "rtp_secure_media=optional,leg_timeout=30]")
        self.assertEqual(render_bridge(plan, "1000", D), expected)
        self.assertEqual(render_bridge(plan, "1000", D, external=lambda n, s: None), expected)

    def test_pstn_in_order_after_the_phones(self):
        r = row("pstn", seconds=20); r["number"] = "2125550100"
        plan = person_endpoints(fwd([row("web", seconds=10), r], mode="sequential"), "1000", 60)
        self.assertEqual(plan["ring_seconds"], 52)  # 10 + 10 (desk rides with web) + 20 + 12 to confirm
        self.assertEqual(render_bridge(plan, "1000", D, external=self.ext).count("|"), 2)

    def test_confirmation_allowance_raises_the_ceiling_only_with_an_outside_leg(self):
        r = row("pstn", seconds=30); r["number"] = "2125550100"
        with_outside = person_endpoints(fwd([row("web", seconds=30), r]), "1000", 30)
        self.assertEqual(with_outside["ring_seconds"], 42)
        without = person_endpoints(fwd([row("web", seconds=30)]), "1000", 30)
        self.assertEqual(without["ring_seconds"], 30)

    def test_pstn_off_rings_nothing_outside(self):
        r = row("pstn", on=False); r["number"] = "2125550100"
        plan = person_endpoints(fwd([row("web"), r]), "1000", 30)
        self.assertEqual([l["kind"] for l in plan["legs"]], ["web", "desk"])


class Describe(unittest.TestCase):
    def test_line(self):
        plan = person_endpoints(fwd([row("web", seconds=15), row("mobile")], mode="sequential"), "1000", 60)
        self.assertEqual(describe(plan), "rows order web:15s+desk:15s total=30s skipped=mobile")


if __name__ == "__main__":
    unittest.main(verbosity=1)
