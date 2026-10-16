#!/usr/bin/env python3
"""MCM_SIP_CALL_AUTH_V1 - fs-directory-manager side of the SIP call-auth kit.

When FreeSWITCH authenticates an INVITE it copies the directory user's
<variables> onto the call. The directory publishes user_context=default (and
caller_id_*, accountcode=<extension>, user_uuid, company_uuid ...), so after
the FreeSWITCH change every call a user places would run in context "default"
instead of "internal" and carry variables no call carries today. Proven in the
lab: context "default" -> "No Route". The dialplan service accepts "default",
but esl-manager (CallController isInternalExtensionCreate) and cdr-ingest
(extension-to-extension merge, missed-call logic) test context == "internal".

So for an INVITE challenge only (action=sip_auth, sip_auth_method=INVITE) the
answer keeps the password check exactly as for REGISTER (same lookup, same
person-state refusal, same desk-phone digest matching) but publishes ONE
variable, user_context=internal. The call then looks exactly like today's
unauthenticated call. REGISTER and user_call answers are byte-for-byte as before.

Usage: patch_directory.py --in directory_service.py --out FILE
Exit 0 = patched (or already), 2 = anchor not found (nothing written).
"""
import argparse
import py_compile
import sys
import tempfile

MARK = "MCM_SIP_CALL_AUTH_V1"

ANCHOR = '                    company_uuid=row["company_uuid"],\n                )\n'
INSERT = f'''                # {MARK}: answering FreeSWITCH's INVITE challenge. The
                # password and every refusal above are the same as for REGISTER;
                # only the call's variables differ: publishing the person's
                # <variables> would move the call to context "default" and add
                # caller_id/accountcode/... variables no call carries today
                # (esl-manager and cdr-ingest expect context "internal").
                if action == "sip_auth" and str(params.get("sip_auth_method") or "").upper() == "INVITE":
                    response = re.sub(
                        r"<variables>.*?</variables>",
                        '<variables>\\n            <variable name="user_context" value="internal"/>\\n          </variables>',
                        response, count=1, flags=re.S)
'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    text = open(a.inp).read()
    if MARK in text:
        new, state = text, "already"
    else:
        if text.count(ANCHOR) != 1:
            print(f"patch_directory: FAIL anchor found {text.count(ANCHOR)} times, expected 1", file=sys.stderr)
            return 2
        if "import re\n" not in text or 'action = params.get("action", "")' not in text:
            print("patch_directory: FAIL expected 'import re' and the action variable", file=sys.stderr)
            return 2
        new, state = text.replace(ANCHOR, ANCHOR + INSERT), "patched"
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as tf:
        tf.write(new)
    try:
        py_compile.compile(tf.name, doraise=True)
    except py_compile.PyCompileError as e:
        print(f"patch_directory: FAIL does not compile: {e}", file=sys.stderr)
        return 2
    open(a.out, "w").write(new)
    print(f"patch_directory: directory_service.py {state}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
