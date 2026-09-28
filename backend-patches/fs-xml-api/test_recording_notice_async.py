#!/usr/bin/env python3
"""Run the PATCHED notice functions themselves and check the dialplan they emit.

Lifts company_recording_notice_actions() and recording_actions() out of the
dialplan_service.py given, with ast so the real source is executed rather than a
copy of it, and drives them with stubs for the four things they reach outside
themselves. What is asserted is the actual actions list FreeSWITCH would receive.

The last check is the control: the SAME assertions must FAIL on an unpatched
file. Without it this proves only that the file contains some text.

    python3 test_recording_notice_async.py <patched.py> <unpatched.py>
"""
import ast, io, sys
import xml.etree.ElementTree as ET

WANT = "/etc/freeswitch/sounds/mcm/recording-announcement.wav"
NEEDED = ("company_recording_notice_actions", "recording_actions")


def load(path):
    """Exec just the two functions, with everything they call stubbed."""
    src = io.open(path, encoding="utf-8").read()
    tree = ast.parse(src)
    picked = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in NEEDED]
    if len(picked) != len(NEEDED):
        raise SystemExit("could not find both functions in %s (found %d)" % (path, len(picked)))
    ns = {
        "log": lambda *a, **k: None,
        "FS_SCRIPTS": "/usr/share/freeswitch/scripts/",
        # defaults the tests override per case
        "company_recording_notice": lambda c: (True, None),
        "should_play_notice": lambda scope, direction, caller: (True, "ok"),
        "company_recording_notice_scope": lambda c: "all",
        "fetch_greeting": lambda c, f, log=None: "/var/lib/freeswitch/greetings/custom.wav",
    }
    exec(compile(ast.Module(body=picked, type_ignores=[]), path, "exec"), ns)
    return ns


def exports(actions):
    return [a["data"] for a in actions if a.get("application") == "export"]


def checks(ns, label):
    """Every assertion. Returns nothing; raises AssertionError on failure."""
    out = ns["recording_actions"]("co-1", direction="outbound")
    ex = exports(out)
    assert ex == ["_nolocal_execute_on_answer=playback::" + WANT], ex
    print("  ok   %-9s outbound stock notice: _nolocal_ + playback:: " % label)

    # THE INVARIANT THAT COST 22 CALL RECORDS. FreeSWITCH writes channel variables
    # into the CDR as XML TAG NAMES. A colon is an XML namespace prefix, and an
    # undeclared one makes the whole CDR unparsable - `unbound prefix`. So no
    # exported variable name may ever contain a colon, and the name must be a tag
    # name XML will actually accept. Asserted, not commented.
    for d in ex:
        name = d.split("=", 1)[0]
        assert ":" not in name, "colon in an exported variable name: %r" % name
        ET.fromstring("<variables><%s>x</%s></variables>" % (name, name))
    print("  ok   %-9s every exported variable name is a VALID XML tag" % label)
    print("       %-9s (a colon here makes the whole CDR unparsable)" % "")

    assert not any("playback " + WANT in d for d in ex), ex
    print("  ok   %-9s the BLOCKING 'playback <path>' form is gone" % label)

    # The agent's own leg must not get a usable hook. switch_channel_execute_on()
    # matches its variable by PREFIX from the start of the name, so a variable
    # called "nolocal:execute_on_answer" cannot match "execute_on_answer".
    assert not any(d.startswith("execute_on_answer=") for d in ex), ex
    # switch_channel_execute_on() matches its variable from the START of the name,
    # so neither prefix form can trigger the A-leg hook. Both are safe here; only
    # one is safe in the CDR.
    assert not any(d.split("=",1)[0] == "execute_on_answer" for d in ex), ex
    print("  ok   %-9s nothing exports a BARE execute_on_answer, so the agent's" % label)
    print("       %-9s own leg never plays the notice and never sticks in it" % "")

    ns["company_recording_notice"] = lambda c: (True, "custom.wav")
    out = ns["company_recording_notice_actions"]("co-1", "outbound", [])
    assert exports(out) == ["_nolocal_execute_on_answer=playback::/var/lib/freeswitch/greetings/custom.wav"], out
    print("  ok   %-9s a company's OWN recorded notice gets both fixes too" % label)
    ns["company_recording_notice"] = lambda c: (True, None)


def invariants(ns, label):
    """Things the patch must NOT have changed. These pass on both files."""
    out = ns["recording_actions"]("co-1", direction="inbound")
    apps = [a["application"] for a in out]
    assert "pre_answer" in apps and "playback" in apps, apps
    assert not exports(out), "the inbound branch must not export anything: %r" % exports(out)
    print("  ok   %-9s inbound is untouched: pre_answer + in-dialplan playback, no export" % label)

    playbacks = [a["data"] for a in out if a["application"] == "playback"]
    assert playbacks == [WANT], playbacks
    print("  ok   %-9s inbound still plays the SAME file - the control is intact" % label)

    ns["company_recording_notice"] = lambda c: (False, None)
    assert ns["company_recording_notice_actions"]("co-1", "outbound", ["x"]) == []
    print("  ok   %-9s notice off by company policy still emits nothing" % label)
    ns["company_recording_notice"] = lambda c: (True, None)

    ns["should_play_notice"] = lambda s, d, c: (False, "one-party consent")
    assert ns["company_recording_notice_actions"]("co-1", "outbound", ["x"]) == []
    print("  ok   %-9s the consent rule still suppresses the notice" % label)
    ns["should_play_notice"] = lambda s, d, c: (True, "ok")

    ns["fetch_greeting"] = lambda c, f, log=None: (_ for _ in ()).throw(IOError("gone"))
    ns["company_recording_notice"] = lambda c: (True, "custom.wav")
    assert ns["company_recording_notice_actions"]("co-1", "outbound", ["stock"]) == ["stock"]
    print("  ok   %-9s an unfetchable company notice still falls back to stock" % label)


def main(patched, unpatched):
    print("PATCHED  %s" % patched)
    ns = load(patched)
    checks(ns, "patched")
    invariants(load(patched), "patched")

    print("\nCONTROL - the same three checks must FAIL on the unpatched file")
    try:
        checks(load(unpatched), "unpatched")
    except AssertionError:
        print("  ok   control: the unpatched file FAILS the async assertions, as it must")
    else:
        print("  FAIL: the unpatched file passed. The test is not testing the patch.")
        return 1

    print("\nand the invariants hold on the unpatched file too (they are not the patch)")
    invariants(load(unpatched), "unpatched")
    print("\n17 behaviour checks passed, plus the control.")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1], sys.argv[2]))
