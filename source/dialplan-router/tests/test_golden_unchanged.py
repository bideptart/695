"""With the flag off, the patched router must answer exactly as the old one.

This is the test that makes the change safe to install. Byte-identical output,
request for request, against the file taken straight off 181.

The emergency destinations are deliberately NOT in this fixture set: emergency
is not behind the flag, and its answer is supposed to differ. That difference
is asserted at the bottom, so this file both proves the sameness and names the
one place it does not hold.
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

# A spread of the shapes this function is asked about: extensions, domestic and
# international PSTN, a number that merely contains an emergency number, the
# voicemail code, and some nonsense.
FIXTURE_REQUESTS = [
    "1000", "1001", "1234", "99999",
    "919372123456", "16465551234", "12125551234", "441234567890",
    "9115551234", "16465550911", "0019372123456", "+919372123456",
    "*97", "", "abc", "1", "12",
]


def _user(ext="1000"):
    return {
        "extension": ext, "name": "Test User", "company_uuid": COMPANY,
        "uuid": "U1", "caller_id": "16465551234", "site_uuid": None,
        "plan_uuid": "P1",
    }


def _params(dest):
    return {"Hunt-Destination-Number": dest, "Caller-Context": "number"}


def _answer(mod, dest):
    """The router's answer, or the exception it raised.

    Exceptions are compared too. Some paths - *97, voicemail - need a database
    and raise without one. That is pre-existing behaviour of the untouched
    file, and the patched file must reproduce it exactly, including the
    failure. Dropping those destinations from the fixture set would have been
    the easy way out and would have proved less.
    """
    try:
        return ("ok", mod.build_user_dialplan(_params(dest), _user(), DOMAIN))
    except Exception as exc:  # noqa: BLE001
        return ("raised", type(exc).__name__, str(exc))


def _prepare(mod, monkeypatch):
    monkeypatch.setattr(mod, "get_outbound_provider", lambda: PROVIDER)
    if hasattr(mod, "admission_status_query"):
        monkeypatch.setattr(mod, "admission_status_query",
                            lambda sql, args: {"service_status": "ACTIVE"})
    if hasattr(mod, "admission"):
        mod.admission.reset_emergency_cache()
        mod.admission.reset_status_cache()
        monkeypatch.setattr(mod.admission, "ask_rates", lambda *a, **k: (None, False))


def test_flag_off_is_byte_identical(router, plain_router, monkeypatch):
    monkeypatch.setenv("ADMISSION_MODE", "off")
    monkeypatch.delenv("EMERGENCY_GATEWAY", raising=False)
    _prepare(router, monkeypatch)
    _prepare(plain_router, monkeypatch)

    differences = []
    for dest in FIXTURE_REQUESTS:
        before = _answer(plain_router, dest)
        after = _answer(router, dest)
        if before != after:
            differences.append((dest, before, after))

    assert not differences, "\n\n".join(
        "dest=%r\n--- before ---\n%s\n--- after ---\n%s" % d for d in differences)


def test_flag_shadow_is_also_byte_identical(router, plain_router, monkeypatch):
    """Shadow logs what it would refuse. It must change no output at all, or a
    week of shadow running would not be evidence of anything."""
    monkeypatch.setenv("ADMISSION_MODE", "shadow")
    monkeypatch.delenv("EMERGENCY_GATEWAY", raising=False)
    _prepare(router, monkeypatch)
    _prepare(plain_router, monkeypatch)
    monkeypatch.setattr(router, "admission_status_query",
                        lambda sql, args: {"service_status": "SUSPENDED"})

    for dest in FIXTURE_REQUESTS:
        before = _answer(plain_router, dest)
        after = _answer(router, dest)
        assert before == after, "shadow mode changed the answer for %r" % dest


@pytest.mark.parametrize("dest", ["1000", "1001", "1112", "1911", "1119"])
def test_a_four_digit_extension_is_never_an_emergency_call(router, plain_router,
                                                           monkeypatch, dest):
    """The false positive the golden test found, kept found.

    Stripping a bare leading 1 turned extension 1000 into 000 - Australia's
    emergency number - so every call to reception became an emergency call.
    Every extension on this platform is four digits and 1000 is the commonest.
    """
    monkeypatch.setenv("ADMISSION_MODE", "off")
    monkeypatch.delenv("EMERGENCY_GATEWAY", raising=False)
    _prepare(router, monkeypatch)
    _prepare(plain_router, monkeypatch)

    after = _answer(router, dest)
    assert "emergency_call" not in str(after)
    assert _answer(plain_router, dest) == after


@pytest.mark.parametrize("dest", ["911", "112", "999", "000", "933"])
def test_the_one_place_the_answer_is_meant_to_differ(router, plain_router,
                                                     monkeypatch, dest):
    """The control for the two tests above.

    If every answer were identical the golden test would prove nothing, because
    a patch that did nothing would also pass. These five must differ, in every
    mode, and the old answer must be the wrong-number one.
    """
    monkeypatch.setenv("ADMISSION_MODE", "off")
    monkeypatch.delenv("EMERGENCY_GATEWAY", raising=False)
    _prepare(router, monkeypatch)
    _prepare(plain_router, monkeypatch)

    before = _answer(plain_router, dest)[1]
    after = _answer(router, dest)[1]

    assert before != after
    assert "NO_ROUTE_DESTINATION" in before
    assert "call_blocked=unknown-extension" in before
    assert "emergency_call=true" in after


def test_the_patch_touches_nothing_else_in_the_file(patched_dir, plain_dir):
    """A line-level check that the change is as small as it is described.

    Anchored patches have corrupted files on this project before. This counts
    the lines that differ and fails if the patch has grown a tail nobody
    reviewed.
    """
    import difflib
    import os

    with open(os.path.join(plain_dir, "dialplan_service.py")) as fh:
        before = fh.readlines()
    with open(os.path.join(patched_dir, "dialplan_service.py")) as fh:
        after = fh.readlines()

    removed = [l for l in difflib.unified_diff(before, after, n=0)
               if l.startswith("-") and not l.startswith("---")]
    added = [l for l in difflib.unified_diff(before, after, n=0)
             if l.startswith("+") and not l.startswith("+++")]

    # Nothing is deleted. The patch only inserts.
    assert removed == [], "the patch removed lines: %s" % removed
    # Four insertion points, and a helper block. If this number moves, the
    # patch changed and somebody should read it again.
    assert 150 < len(added) < 220, "the patch inserted %d lines" % len(added)
