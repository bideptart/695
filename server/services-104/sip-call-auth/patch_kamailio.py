#!/usr/bin/env python3
"""MCM_SIP_CALL_AUTH_V1 - Kamailio side of the SIP call-auth kit ("proper" mode).

FreeSWITCH checks the password (interim mode, patch_fs.py). It cannot check
WHO the caller claims to be against WHOSE password was used, and it cannot see
the caller's real address (everything reaches it from 127.0.0.1). Kamailio can.
Three additions to include/routing.cfg, all inside MCM_SIP_CALL_AUTH_V1 markers:

 1. route[MCM_CALLAUTH_BIND], called from route[INVITE] just before a user
    INVITE is dispatched to FreeSWITCH. When the INVITE carries
    Proxy-Authorization, the credentials must belong to the caller in From:
      - realm  == From domain                      (the company)
      - login  == From user, compared on the extension part before "_",
                  so 1000_web / 1000_mobile / 1000_p2 all match From 1000*
    Without this, a valid login of company A can answer the challenge while
    From says company B, and the dialplan (which reads X-Domain = From domain)
    would treat the call as B's. Mode "log" only writes
    "MCM_CALLAUTH identity mismatch"; mode "enforce" also refuses with 403.
 2. failure_route[DIALOG_FAILOVER]: FreeSWITCH refusing an INVITE that
    carried credentials (403) is logged as "SIPAUTHFAIL from <real ip>", the
    same line route REGISTRAR_FAILOVER already writes for REGISTER, so a ban
    rule can cover password guessing over INVITE too.
 3. route[CHECK_SOURCE_TYPE]: a client-supplied X-Domain header is removed
    before Kamailio appends its own (X-Domain is the first thing the dialplan
    reads to decide the company).

Usage: patch_kamailio.py --in routing.cfg --out routing.cfg [--bind log|enforce]
Exit 0 = patched (or already), 2 = an anchor was not found (nothing written).
"""
import argparse
import re
import sys

MARK = "MCM_SIP_CALL_AUTH_V1"

DEFINE_BLOCK = """
# {mark} (begin) - SIP call auth, Kamailio edge checks. Kit:
# server/services-104/apply-sip-call-auth.sh. Identity binding mode: {mode}.
# "enforce" = refuse an INVITE whose credentials are not the From caller's;
# "log" = only write "MCM_CALLAUTH identity mismatch". Change = edit the next
# line (#!define vs ##!define) and restart Kamailio.
{define}MCM_CALLAUTH_BIND_ENFORCE
# {mark} (end)
"""

BIND_ROUTE = r"""
# {mark} (begin) ------------------------------------------------------------
# An INVITE that answers FreeSWITCH's 407 must use the From caller's own login:
# same company (realm == From domain) and same extension (the part of the login
# before "_": 1000_web, 1000_mobile and 1000_p2 are all extension 1000).
route[MCM_CALLAUTH_BIND] {
    if (!is_present_hf("Proxy-Authorization")) {
        return;
    }
    $var(cauth_login) = $(aU{s.select,0,_});
    $var(cauth_from) = $(fU{s.select,0,_});
    if ($var(cauth_login) != $null && $var(cauth_login) == $var(cauth_from)
            && $(ar{s.tolower}) == $(fd{s.tolower})) {
        return;
    }
    xlog("L_WARN", "[$ci][$rm]: MCM_CALLAUTH identity mismatch from $si: login [$aU@$ar] from [$fU@$fd]\n");
#!ifdef MCM_CALLAUTH_BIND_ENFORCE
    xlog("L_WARN", "[$ci][$rm]: SIPAUTHFAIL from $si for [$fU@$fd]\n");
    send_reply("403", "Credentials do not match caller");
    exit;
#!endif
}
# {mark} (end) --------------------------------------------------------------
"""

FAILOVER_SNIPPET = """    # {mark}: FreeSWITCH refused the credentials of a call (wrong password,
    # no such login, person suspended/removed). Logged with the real source
    # address, which only this proxy knows, in the same form REGISTRAR_FAILOVER
    # uses for REGISTER. A dialplan refusal (blocked number, toll-fraud guard)
    # is also a 403 but carries "Reason: Q.850;cause=..."; the auth refusal
    # carries none (checked in the lab), so only the latter is counted.
    if (t_check_status("403") && is_present_hf("Proxy-Authorization")
            && $T_rpl($hdr(Reason)) == $null) {{
        xlog("L_WARN", "[$ci][$rm]: SIPAUTHFAIL from $si for [$fU@$fd]\\n");
    }}
"""


def block(text, header):
    """(start, end) of a top-level block 'header {' ... matching '}'."""
    i = text.find(header)
    if i < 0:
        raise ValueError(f"block not found: {header}")
    j = text.index("{", i)
    depth = 0
    for k in range(j, len(text)):
        if text[k] == "{":
            depth += 1
        elif text[k] == "}":
            depth -= 1
            if depth == 0:
                return i, k + 1
    raise ValueError(f"unbalanced block: {header}")


def patch(text, mode):
    if MARK in text:
        return text, "already"
    # 1. define block right after the title line
    title = "####### Routing Logic ########\n"
    if not text.startswith(title):
        raise ValueError("routing.cfg does not start with the expected title line")
    define = "#!define " if mode == "enforce" else "##!define "
    text = title + DEFINE_BLOCK.format(mark=MARK, mode=mode, define=define) + text[len(title):]

    # 2. strip a client X-Domain before ours is appended (user branch only)
    anchor = '    append_hf("SIPXFROMUSER:1\\r\\n");\n    append_hf("X-Domain: $fd\\r\\n");\n'
    if text.count(anchor) != 1:
        raise ValueError(f"X-Domain anchor found {text.count(anchor)} times, expected 1")
    s, e = block(text, "route[CHECK_SOURCE_TYPE]")
    if anchor not in text[s:e]:
        raise ValueError("X-Domain anchor is not inside route[CHECK_SOURCE_TYPE]")
    text = text.replace(anchor, f'    remove_hf("X-Domain");   # {MARK}: only ours below counts\n' + anchor)

    # 3. identity binding just before a user INVITE is dispatched
    s, e = block(text, "route[INVITE]")
    body = text[s:e]
    disp = "    $var(dispatch_setid) = $sht(dispatcher_sipcore_sets=>$fu);\n"
    if body.count(disp) != 1:
        raise ValueError("dispatch anchor in route[INVITE] not found exactly once")
    body = body.replace(disp, f"    route(MCM_CALLAUTH_BIND);   # {MARK}\n" + disp)
    text = text[:s] + body + text[e:]

    # 4. SIPAUTHFAIL for INVITE in DIALOG_FAILOVER
    s, e = block(text, "failure_route[DIALOG_FAILOVER]")
    body = text[s:e]
    st = '    if (t_check_status("400|403|407|480|486|488")) {\n'
    if body.count(st) != 1:
        raise ValueError("status anchor in DIALOG_FAILOVER not found exactly once")
    body = body.replace(st, FAILOVER_SNIPPET.format(mark=MARK) + st)
    text = text[:s] + body + text[e:]

    # 5. the binding route itself, at the end
    text = text.rstrip("\n") + "\n" + BIND_ROUTE.replace("{mark}", MARK)
    return text, "patched"


def set_mode(text, mode):
    """Flip the define of an already patched file."""
    new = re.sub(r"^#?#!define MCM_CALLAUTH_BIND_ENFORCE$",
                 ("#!define" if mode == "enforce" else "##!define") + " MCM_CALLAUTH_BIND_ENFORCE",
                 text, flags=re.M)
    new = re.sub(r"Identity binding mode: \w+\.", f"Identity binding mode: {mode}.", new)
    return new


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--bind", choices=["log", "enforce"], default="log")
    a = ap.parse_args()
    try:
        text = open(a.inp).read()
        new, state = patch(text, a.bind)
        if state == "already":
            new = set_mode(text, a.bind)
    except (OSError, ValueError) as e:
        print(f"patch_kamailio: FAIL {e}", file=sys.stderr)
        return 2
    open(a.out, "w").write(new)
    print(f"patch_kamailio: routing.cfg {state} (bind={a.bind})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
