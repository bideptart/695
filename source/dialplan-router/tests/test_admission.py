"""The pure parts of admission.py, table-driven."""

import pytest


# --- normalisation ---------------------------------------------------------

MATCHES = [
    "911", "+911", "9-1-1", " 911 ",
    "+1911", "0911", "00911",
    "77701911", "77705911", "6732911", "777011911",
    "933", "112", "+112", "999", "000", "108",
]

NO_MATCH = [
    "", "abc",
    # The false positive the golden test caught. Every extension on this
    # platform is four digits and 1000 is the commonest one.
    "1000", "1001", "1112", "1119", "1911",
    # The same fault one digit further out, found by the 22 Sep audit: a
    # single leading 0 is a NATIONAL trunk prefix, so no country code follows
    # it. Without that, 01000 reduced to 1000 and then to 000.
    "01000", "01001", "01911", "001000", "0001000",
    # Only a leading "+" licenses a country-code strip. "001911" is an
    # international prefix plus a country code plus 911 - a form nobody dials
    # in an emergency - and treating it as one is what let "001000" through.
    "9115551234", "16465550911", "19115551234",
    "441234567890", "911234", "100200", "777019115551234",
    # Known and deliberate: only the NANP "+1" country code is reduced, because
    # it is the only one this platform's own numbering uses. "+61000" is not a
    # form anybody dials - an Australian caller dials 000 - and a general
    # country-code stripper would need the router's whole calling-code table
    # and would widen the false-positive risk the 1000 case already showed.
    # Recorded in OUTSTANDING.md.
    "+61000", "+44999",
]


@pytest.fixture(autouse=True)
def cold(admission):
    admission.reset_emergency_cache()
    admission.reset_status_cache()
    yield
    admission.reset_emergency_cache()
    admission.reset_status_cache()


def index(admission, rows=None):
    return admission.load_emergency_numbers(lambda: rows) if rows else \
        admission.load_emergency_numbers(None)


@pytest.mark.parametrize("dialled", MATCHES)
def test_these_are_emergency_numbers(admission, dialled):
    assert admission.match_emergency(dialled, index(admission)) is not None


@pytest.mark.parametrize("dialled", NO_MATCH)
def test_these_are_not(admission, dialled):
    assert admission.match_emergency(dialled, index(admission)) is None


def test_a_bare_leading_one_is_never_stripped(admission):
    """The rule, stated as a test so nobody widens it by accident.

    "+1911" is an international form and reduces to 911. A bare "1911" is not,
    and must not, because "1000" is an extension and "000" is an emergency
    number.
    """
    assert "911" in admission.short_dial_forms("+1911")
    assert "911" not in admission.short_dial_forms("1911")
    assert "000" not in admission.short_dial_forms("1000")


def test_a_trunk_zero_does_not_license_a_country_code(admission):
    """The 22 Sep audit's finding, kept found.

    "00" is the international prefix and a country code may follow it. A single
    "0" is a national trunk prefix and nothing may. Without the distinction
    01000 reduced to 1000 and then to 000.
    """
    assert "911" in admission.short_dial_forms("0911")      # trunk + emergency
    assert "911" in admission.short_dial_forms("00911")     # international + emergency
    assert "911" not in admission.short_dial_forms("001911")  # cc after 00: not licensed
    assert "000" not in admission.short_dial_forms("01000")  # trunk + extension
    assert "000" not in admission.short_dial_forms("001000")


def test_the_country_is_ignored(admission):
    rows = [("GB", "999", "Emergency services")]
    row = admission.match_emergency("999", index(admission, rows))
    assert row is not None and row[0] == "GB"


# --- the list fails open ---------------------------------------------------

def test_a_missing_table_still_matches(admission):
    def boom():
        raise Exception("Table 'emergency_numbers' doesn't exist")
    assert admission.match_emergency("911", admission.load_emergency_numbers(boom))
    assert admission.using_fallback_list()


def test_an_empty_table_still_matches(admission):
    assert admission.match_emergency("112", admission.load_emergency_numbers(lambda: []))


def test_the_builtin_list_holds_every_number_the_contract_names(admission):
    idx = admission.load_emergency_numbers(None)
    for number in ["911", "933", "112", "999", "000", "111", "110", "119",
                   "100", "101", "102", "108"]:
        assert number in idx, "the built-in list is missing %s" % number


def test_the_list_is_cached_and_expires(admission):
    calls = {"n": 0}

    def reader():
        calls["n"] += 1
        return [("US", "911", "Emergency services")]

    clock = {"t": 1000.0}
    for _ in range(3):
        admission.load_emergency_numbers(reader, now=lambda: clock["t"])
    assert calls["n"] == 1
    clock["t"] += admission.EMERGENCY_CACHE_SECONDS + 1
    admission.load_emergency_numbers(reader, now=lambda: clock["t"])
    assert calls["n"] == 2


def test_a_failed_read_is_retried_soon(admission):
    calls = {"n": 0}

    def reader():
        calls["n"] += 1
        raise Exception("down")

    clock = {"t": 1000.0}
    admission.load_emergency_numbers(reader, now=lambda: clock["t"])
    clock["t"] += 31
    admission.load_emergency_numbers(reader, now=lambda: clock["t"])
    assert calls["n"] == 2, "a failure must not be cached for the whole window"


# --- the decision ----------------------------------------------------------

def test_decide(admission):
    A, R, S, C = (admission.ACTIVE, admission.RESTRICTED,
                  admission.SUSPENDED, admission.CANCELLED)
    cases = [
        # (kwargs, allowed, reason)
        (dict(status=A), True, None),
        (dict(status=S), False, admission.REASON_SUSPENDED),
        (dict(status=C), False, admission.REASON_SUSPENDED),
        (dict(status=R), False, admission.REASON_RESTRICTED),
        (dict(status=R, plan_covered=True), True, None),
        (dict(status=A, rates_refusal=admission.REASON_NO_BALANCE),
         False, admission.REASON_NO_BALANCE),
        # Rates service down: ordinary calls proceed. Deliberate.
        (dict(status=A, rates_reachable=False), True, None),
        # ...but a suspended company stays refused, because the status is read
        # from the companies row as well.
        (dict(status=S, rates_reachable=False), False, admission.REASON_SUSPENDED),
        # Internal calls cost nothing.
        (dict(internal=True, status=S), True, None),
        (dict(internal=True, status=R), True, None),
        (dict(internal=True, status=A,
              rates_refusal=admission.REASON_NO_BALANCE), True, None),
        # Cancelled is the end of the service.
        (dict(internal=True, status=C), False, admission.REASON_SUSPENDED),
        # Emergency, in every one of those states.
        (dict(emergency=True, status=S), True, None),
        (dict(emergency=True, status=C), True, None),
        (dict(emergency=True, status=R), True, None),
        (dict(emergency=True, status=A,
              rates_refusal=admission.REASON_NO_BALANCE), True, None),
        (dict(emergency=True, status=S, rates_reachable=False), True, None),
    ]
    for kwargs, allowed, reason in cases:
        got_allowed, got_reason, _ = admission.decide(**kwargs)
        assert got_allowed is allowed, kwargs
        assert got_reason == reason, kwargs


def test_emergency_is_never_refused_whatever_else_is_true(admission):
    for status in (admission.ACTIVE, admission.RESTRICTED, admission.SUSPENDED,
                   admission.CANCELLED, "NONSENSE", ""):
        for reachable in (True, False):
            for refusal in (None, admission.REASON_NO_BALANCE,
                            admission.REASON_SUSPENDED):
                allowed, reason, klass = admission.decide(
                    emergency=True, status=status, rates_reachable=reachable,
                    rates_refusal=refusal)
                assert allowed and reason is None
                assert klass == admission.CLASS_EMERGENCY


def test_parse_service_status(admission):
    assert admission.parse_service_status("") == admission.ACTIVE
    assert admission.parse_service_status(None) == admission.ACTIVE
    assert admission.parse_service_status("banana") == admission.ACTIVE
    assert admission.parse_service_status(" suspended ") == admission.SUSPENDED
    assert admission.parse_service_status("Cancelled") == admission.CANCELLED


def test_admission_mode_defaults_to_shadow(admission):
    assert admission.admission_mode({}) == admission.MODE_SHADOW
    assert admission.admission_mode({"ADMISSION_MODE": "nonsense"}) == admission.MODE_SHADOW
    assert admission.admission_mode({"ADMISSION_MODE": "ENFORCE"}) == admission.MODE_ENFORCE
    assert admission.admission_mode({"ADMISSION_MODE": "off"}) == admission.MODE_OFF


# --- the service status read ----------------------------------------------

def test_absent_column_reads_as_active_and_is_only_complained_about_once(admission):
    said = []

    def boom(sql, args):
        raise Exception("Unknown column 'service_status' in 'field list'")

    for _ in range(3):
        assert admission.service_status(
            boom, "C1", logger=lambda *a, **k: said.append(a)) == admission.ACTIVE
    assert len(said) == 1


def test_a_suspended_company_is_read(admission):
    assert admission.service_status(
        lambda sql, args: {"service_status": "SUSPENDED"}, "C1") == admission.SUSPENDED


# --- the dialstrings -------------------------------------------------------

def test_emergency_dialstring_accepts_the_shapes_a_gateway_might_take(admission):
    assert "sofia/gateway/e911/911" in admission.emergency_dialstring("e911", "911", "123")
    assert "sofia/external-carrier/911@1.2.3.4" in admission.emergency_dialstring("1.2.3.4", "911", "123")
    assert "sofia/external-carrier/911" in admission.emergency_dialstring(
        "sofia/external-carrier", "911", "123")


def test_the_unroutable_answer_cannot_be_mistaken_for_a_wrong_number(admission):
    actions = admission.emergency_unroutable_actions("911", "C1", "1000")
    rendered = str(actions)
    assert "EMERGENCY_UNROUTABLE" in rendered
    assert "NETWORK_OUT_OF_ORDER" in rendered
    assert "NO_ROUTE_DESTINATION" not in rendered
    assert any(a["application"] == "log" and "CRIT" in a["data"] for a in actions)
