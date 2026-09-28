"""D2 carrier attribution, and D-PA4-9: an unknown trunk IP must be recorded.

The audit found that a leg whose SIP host is not in CARRIER_HOSTS produced no
attribution row at all. That matters beyond cost: cdr-ingest.py decides leg
roles with the same set, so an unrecognised trunk also stops the pair merging
and one call becomes two call_history rows. Recording the host is what makes a
new carrier IP findable.

Pure-logic tests; no database and no network. Nothing touches 104.194.8.181.
"""
import carrier_attribution as ca


CARRIER_HOSTS = {"46.19.210.19", "38.147.130.91"}


def leg(from_host=None, to_host=None, **extra):
    return {"_sip_from_host": from_host, "_sip_to_host": to_host,
            "xml_cdr_uuid": "uuid-1", "direction": "Outbound", **extra}


def note_one(the_leg):
    bucket = []
    ca.note(bucket, "mcm_test", 42, the_leg, the_leg, CARRIER_HOSTS)
    return bucket


# ----------------------------------------------------------------- known carriers
def test_a_known_carrier_host_is_recorded():
    rows = note_one(leg(from_host="38.147.130.91", to_host="tenant.example.com"))
    assert len(rows) == 1
    assert rows[0]["carrier_host"] == "38.147.130.91"
    assert rows[0]["unknown_host"] is False


def test_a_port_is_stripped_before_comparing():
    rows = note_one(leg(from_host="38.147.130.91:5060"))
    assert rows and rows[0]["carrier_host"] == "38.147.130.91"


def test_one_owner_resolves_to_that_provider():
    row = ca.resolve({"carrier_host": "38.147.130.91"}, {"38.147.130.91": "prov-1"})
    assert row["provider_uuid"] == "prov-1"
    assert row["resolution"] == ca.RESOLVED


def test_two_owners_never_guess():
    """Two active providers share 38.147.130.91 on 181 today."""
    row = ca.resolve({"carrier_host": "38.147.130.91"}, {"38.147.130.91": None})
    assert row["provider_uuid"] is None
    assert row["resolution"] == ca.AMBIGUOUS


def test_a_known_carrier_no_provider_owns_is_unmapped():
    """The five DIDWW signalling IPs have no provider row at all."""
    row = ca.resolve({"carrier_host": "46.19.210.19"}, {})
    assert row["provider_uuid"] is None
    assert row["resolution"] == ca.UNMAPPED
    assert row["carrier_label"] == "DIDWW", "the fallback label must still name the carrier"


# ----------------------------------------------------------------- D-PA4-9
def test_an_unknown_trunk_ip_is_recorded_rather_than_dropped():
    """The proof. This produced no row at all before."""
    rows = note_one(leg(from_host="203.0.113.7", to_host="tenant.example.com"))
    assert len(rows) == 1, "an unrecognised trunk IP produced no attribution row"
    assert rows[0]["carrier_host"] == "203.0.113.7"
    assert rows[0]["unknown_host"] is True
    resolved = ca.resolve(rows[0], {})
    assert resolved["resolution"] == ca.UNKNOWN_HOST
    assert resolved["provider_uuid"] is None, "an unknown host must never get a provider"
    assert len(ca.UNKNOWN_HOST) <= 12, "resolution is VARCHAR(12)"


def test_control_an_internal_leg_is_still_not_recorded():
    """The control that stops the fix above becoming noise: an
    extension-to-extension leg touches no public IP and must produce nothing."""
    assert note_one(leg(from_host="127.0.0.1", to_host="tenant.example.com")) == []
    assert note_one(leg(from_host="10.0.0.5", to_host="192.168.1.20")) == []
    assert note_one(leg(from_host="tenant.example.com", to_host="other.example.com")) == []


def test_a_leg_with_no_hosts_at_all_is_not_recorded():
    assert note_one(leg()) == []


def test_note_never_raises_whatever_it_is_given():
    """Attribution must never be able to break mediation."""
    bucket = []
    for bad in (None, {}, {"_sip_from_host": object()}, {"_sip_from_host": 12345}):
        ca.note(bucket, "mcm_test", 1, bad, bad, CARRIER_HOSTS)
    ca.note(bucket, "mcm_test", None, leg(from_host="38.147.130.91"), {}, CARRIER_HOSTS)
    assert all(isinstance(r, dict) for r in bucket)


def test_bare_host_handles_ipv6_and_ports():
    assert ca.bare_host("[2001:db8::1]:5060") == "2001:db8::1"
    assert ca.bare_host("1.2.3.4:5060") == "1.2.3.4"
    assert ca.bare_host("  ") is None
