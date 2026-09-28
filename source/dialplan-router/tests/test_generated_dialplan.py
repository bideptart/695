"""What the router hands FreeSWITCH, in each state.

Every assertion is on generated dialplan XML. No call is placed, no emergency
number is dialled, nothing touches 181.
"""

import pytest

DOMAIN = "1789466684217.mycountrymobile.com"
COMPANY = "f19350a4-b7e9-4b30-a697-1a15be9ad07c"

PROVIDER = {
    "uuid": "60bde841-28fd-4356-b056-906e57d93ec8",
    "name": "Ucaas Callcenter",
    "host_ip_outbound": "38.147.130.91",
    "add_prefix": "77701",
    "remove_prefix": "",
    "failover_provider": "",
}


def user(ext="1000"):
    return {
        "extension": ext, "name": "Test User", "company_uuid": COMPANY,
        "uuid": "U1", "caller_id": "16465551234", "site_uuid": None,
        "plan_uuid": "P1",
    }


def params(dest):
    return {"Hunt-Destination-Number": dest, "Caller-Context": "number"}


@pytest.fixture(autouse=True)
def clean(router, admission, monkeypatch):
    """Every test starts with cold caches, a known provider and no rates URL."""
    router.admission.reset_emergency_cache()
    router.admission.reset_status_cache()
    monkeypatch.setattr(router, "get_outbound_provider", lambda: PROVIDER)
    monkeypatch.setenv("ADMISSION_MODE", "enforce")
    monkeypatch.delenv("EMERGENCY_GATEWAY", raising=False)
    # No rates service by default; each test that wants one says so.
    monkeypatch.setattr(router.admission, "ask_rates", lambda *a, **k: (None, False))
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "ACTIVE"})
    yield
    router.admission.reset_emergency_cache()
    router.admission.reset_status_cache()


def route(router, dest, ext="1000"):
    return router.build_user_dialplan(params(dest), user(ext), DOMAIN)


def refuses_with(xml, reason):
    return ("DIALSTATUS=%s" % reason) in xml


# --- ordinary calls --------------------------------------------------------

def test_extension_call_is_untouched(router, monkeypatch):
    # 1001 matches nobody in this fixture, so the router's own "wrong number"
    # answer is what should come back - unchanged by this lane.
    xml = route(router, "1001")
    assert "call_blocked=unknown-extension" in xml
    assert "NO_ROUTE_DESTINATION" in xml
    assert "emergency_call" not in xml


def test_pstn_call_allowed_reaches_the_carrier(router):
    xml = route(router, "919372123456")
    assert "sofia/external-carrier/" in xml
    assert "77701919372123456" in xml
    assert "DIALSTATUS=" not in xml


def test_suspended_company_is_refused(router, monkeypatch):
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "SUSPENDED"})
    xml = route(router, "919372123456")
    assert refuses_with(xml, "ACCOUNT_SUSPENDED")
    assert "sofia/external-carrier/" not in xml


def test_cancelled_company_is_refused(router, monkeypatch):
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "CANCELLED"})
    xml = route(router, "919372123456")
    assert refuses_with(xml, "ACCOUNT_SUSPENDED")


def test_restricted_company_chargeable_is_refused(router, monkeypatch):
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "RESTRICTED"})
    xml = route(router, "919372123456")
    assert refuses_with(xml, "ACCOUNT_RESTRICTED")


def test_restricted_company_free_destination_connects(router, monkeypatch):
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "RESTRICTED"})
    monkeypatch.setattr(router.admission, "ask_rates", lambda *a, **k: (
        {"success": True, "message": "success", "admission": "checked",
         "plan": {"allowed_countries_flag": True}}, True))
    xml = route(router, "16465559999")
    assert not refuses_with(xml, "ACCOUNT_RESTRICTED")
    assert "sofia/external-carrier/" in xml


def test_zero_wallet_is_refused(router, monkeypatch):
    monkeypatch.setattr(router.admission, "ask_rates", lambda *a, **k: (
        {"success": False, "message": "INSUFFICIENT_BALANCE",
         "admission": "checked", "destination_class": "chargeable"}, True))
    xml = route(router, "919372123456")
    assert refuses_with(xml, "INSUFFICIENT_BALANCE")
    assert "sofia/external-carrier/" not in xml


def test_rates_service_down_lets_ordinary_calls_through(router, monkeypatch):
    # Fail open, deliberately: one API blip must not take all calling down.
    monkeypatch.setattr(router.admission, "ask_rates", lambda *a, **k: (None, False))
    xml = route(router, "919372123456")
    assert "sofia/external-carrier/" in xml
    assert "DIALSTATUS=" not in xml


def test_rates_service_down_still_refuses_a_suspended_company(router, monkeypatch):
    # The one direction fail-open must not open. The status is read from the
    # companies row as well as from the rates service.
    monkeypatch.setattr(router.admission, "ask_rates", lambda *a, **k: (None, False))
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "SUSPENDED"})
    xml = route(router, "919372123456")
    assert refuses_with(xml, "ACCOUNT_SUSPENDED")


def test_absent_service_status_column_reads_as_active(router, monkeypatch):
    def boom(sql, args):
        raise Exception("Unknown column 'service_status' in 'field list'")
    monkeypatch.setattr(router, "admission_status_query", boom)
    xml = route(router, "919372123456")
    assert "sofia/external-carrier/" in xml
    assert "DIALSTATUS=" not in xml


def test_internal_call_is_never_refused_for_money(router, monkeypatch):
    # An extension-to-extension call costs nothing, so the wallet never sees
    # it. 1001 matches nobody here, but the point is that the answer is the
    # router's own wrong-number answer and not a money refusal.
    monkeypatch.setattr(router.admission, "ask_rates", lambda *a, **k: (
        {"success": False, "message": "INSUFFICIENT_BALANCE"}, True))
    xml = route(router, "1001")
    assert not refuses_with(xml, "INSUFFICIENT_BALANCE")


# --- emergency, in every one of those states -------------------------------

EMERGENCY_FORMS = ["911", "112", "999", "000", "933", "108", "+1911", "0911"]


@pytest.mark.parametrize("dest", EMERGENCY_FORMS)
def test_emergency_is_never_a_wrong_number(router, dest):
    xml = route(router, dest)
    assert "emergency_call=true" in xml
    assert "call_blocked=unknown-extension" not in xml
    assert "NO_ROUTE_DESTINATION" not in xml


@pytest.mark.parametrize("status", ["ACTIVE", "RESTRICTED", "SUSPENDED", "CANCELLED"])
def test_emergency_survives_every_service_status(router, monkeypatch, status):
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": status})
    xml = route(router, "911")
    assert "emergency_call=true" in xml
    assert not refuses_with(xml, "ACCOUNT_SUSPENDED")
    assert not refuses_with(xml, "ACCOUNT_RESTRICTED")


def test_emergency_survives_a_zero_wallet(router, monkeypatch):
    monkeypatch.setattr(router.admission, "ask_rates", lambda *a, **k: (
        {"success": False, "message": "INSUFFICIENT_BALANCE"}, True))
    xml = route(router, "911")
    assert "emergency_call=true" in xml
    assert not refuses_with(xml, "INSUFFICIENT_BALANCE")


def test_emergency_survives_the_rates_service_being_down(router, monkeypatch):
    monkeypatch.setattr(router.admission, "ask_rates", lambda *a, **k: (None, False))
    xml = route(router, "911")
    assert "emergency_call=true" in xml


def test_emergency_survives_the_database_being_down(router, monkeypatch):
    # The built-in list is the reason this works. It is the only check on the
    # whole path that fails open.
    def boom(*a, **k):
        raise Exception("database is gone")
    monkeypatch.setattr(router, "admission_emergency_reader", boom)
    monkeypatch.setattr(router, "admission_status_query", boom)
    router.admission.reset_emergency_cache()
    xml = route(router, "911")
    assert "emergency_call=true" in xml


def test_emergency_with_a_gateway_bridges_with_the_callers_number(router, monkeypatch):
    monkeypatch.setenv("EMERGENCY_GATEWAY", "emergency-trunk")
    xml = route(router, "911")
    assert "sofia/gateway/emergency-trunk/911" in xml
    assert "effective_caller_id_number=16465551234" in xml
    assert "billable=false" in xml
    assert "outbound_charge_type=EMERGENCY" in xml
    # Not rated and not counted.
    assert "sell_rate" not in xml
    assert "plan_rate_id" not in xml


def test_emergency_without_a_gateway_fails_loudly_not_silently(router):
    xml = route(router, "911")
    assert refuses_with(xml, "EMERGENCY_UNROUTABLE")
    assert "CRIT EMERGENCY_UNROUTABLE" in xml
    assert "NETWORK_OUT_OF_ORDER" in xml
    # The thing it must never look like.
    assert "NO_ROUTE_DESTINATION" not in xml
    assert "call_blocked=unknown-extension" not in xml


def test_emergency_beats_a_colliding_extension(router, monkeypatch):
    """The conflict rule, proved rather than assumed.

    No tenant uses a three-digit extension today - all 4,189 rows in `users`
    are four digits, measured on 181 on 21 Sep 2026 - but the rule must hold
    if one is ever created. Here 911 is made to resolve to a real person and
    the emergency branch must still win.
    """
    monkeypatch.setattr(router, "lookup_user",
                        lambda domain, username: {
                            "extension": "911", "name": "Reception",
                            "company_uuid": COMPANY, "uuid": "U2",
                            "caller_id": "16465551234", "site_uuid": None})
    xml = route(router, "911")
    assert "emergency_call=true" in xml
    assert "Reception" not in xml


def test_a_real_number_containing_911_is_not_an_emergency_call(router):
    # The control for every test above. Without it a passing emergency test
    # would only prove that something matched.
    xml = route(router, "9115551234")
    assert "emergency_call=true" not in xml
    assert "sofia/external-carrier/" in xml


# --- the feature flag ------------------------------------------------------

def test_shadow_mode_refuses_nothing(router, monkeypatch):
    monkeypatch.setenv("ADMISSION_MODE", "shadow")
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "SUSPENDED"})
    xml = route(router, "919372123456")
    assert not refuses_with(xml, "ACCOUNT_SUSPENDED")
    assert "sofia/external-carrier/" in xml


def test_off_mode_refuses_nothing(router, monkeypatch):
    monkeypatch.setenv("ADMISSION_MODE", "off")
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "SUSPENDED"})
    xml = route(router, "919372123456")
    assert not refuses_with(xml, "ACCOUNT_SUSPENDED")


def test_emergency_is_not_behind_the_flag(router, monkeypatch):
    # Emergency-first is a correctness fix, not a policy to trial.
    monkeypatch.setenv("ADMISSION_MODE", "off")
    xml = route(router, "911")
    assert "emergency_call=true" in xml
