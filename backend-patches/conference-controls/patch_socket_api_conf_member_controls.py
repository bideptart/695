#!/usr/bin/env python3
"""socket-api: relay "conf-member-control", with tenant and requester stamped from the token.

Applies to the DEPLOYED bundle on 104.194.8.181:
    /var/www/prod/socket-api/dist/src/index.js
Written against the copy fetched read-only on 21 Sep 2026
(99,729 bytes, md5 89a61bd6334946c2bb7cf56c67535df0).

This is the other half of patch_esl_manager_conf_member_controls.py. esl-manager
refuses a mute / hold request unless it names the requester's tenant and the
requester's extension - and it must not take the browser's word for either. This
service is where the socket's verified token lives, so this is where both are
stamped, exactly as MCM_TAKE_CALL already does for call-transfer:

    data.domain              = the token's domain
    data.requested_extension = the token's extension
    data.requested_by        = the token's user uuid

A socket whose token carries no domain or extension is refused here and nothing
is published. Whatever the browser put in those three fields is overwritten.

THE BUNDLE'S SHAPE. This is a webpack eval build: each module's source sits
inside a JavaScript string, so quotes are stored as \\" and newlines as the two
characters \\n. The anchors and the inserted text below are written in that
stored form. `node --check` on the file would only prove the OUTER file parses,
so after patching the module string is evaluated back into source and compiled
with vm.Script - the inner code is syntax-checked too, or the backup is restored.

    python3 patch_socket_api_conf_member_controls.py --check [BUNDLE]
    python3 patch_socket_api_conf_member_controls.py [BUNDLE]
Safe to re-run. Every anchor must match exactly once or nothing is written.
"""
import io
import shutil
import subprocess
import sys
import time

BUNDLE_DEFAULT = "/var/www/prod/socket-api/dist/src/index.js"
MARKER = "MCM_CONF_MEMBER_CTL"

# 1. the list of browser events that are relayed at all
LIST_OLD = '\\"remove-call-conf\\",\\n'
LIST_NEW = LIST_OLD + '            \\"conf-member-control\\",\\n'

# 2. the stamp. `data.type = event;` alone matches FIVE times in this bundle - other
#    handlers use the same line - and the first draft of this patch was refused by
#    its own exact-once rule for that reason. The relay loop is the only one
#    followed by the MCM_TAKE_CALL comment, so that pair is the anchor.
PIN_TAIL = '                    /* MCM_TAKE_CALL:'
PIN_OLD = 'data.type = event;\\n' + PIN_TAIL
PIN_NEW = 'data.type = event;\\n' + (
    # MCM_CONF_MEMBER_CTL, extended 22 Sep 2026 to also cover "remove-call-conf".
    # esl-manager's removeCallToConf now delegates to the same gate
    # confMemberControl uses (closing the cross-tenant uuid_kill hole reported
    # 21 Sep), which REQUIRES a stamped domain and requested_extension.
    # remove-call-conf is the pre-existing Drop button's own event name, sent
    # by the frontend since conferencing was built - stamping it only under
    # "conf-member-control" would have left every ordinary Drop refused with
    # "no-tenant-on-request" the moment the esl-manager half of this fix
    # landed, breaking a feature that works today while fixing the hole. Both
    # event names are stamped identically; the browser still never supplies
    # tenant or requester for either.
    '                    /* MCM_CONF_MEMBER_CTL: muting, holding or dropping ONE person on a conference. Tenant and requester come from the verified token, never from the browser; esl-manager refuses anything that arrives without them. */\\n'
    '                    if (event === \\"conf-member-control\\" || event === \\"remove-call-conf\\") {\\n'
    '                        const u = (socket && socket.user) || {};\\n'
    '                        data.domain = String(u.domain || \\"\\").trim();\\n'
    '                        data.requested_extension = String(u.extension || \\"\\").trim();\\n'
    '                        data.requested_by = u.uuid || u.user_uuid || u.userUuid || \\"\\";\\n'
    '                        if (!data.domain || !data.requested_extension) { console.warn(\\"[\\" + event + \\"] refused: no extension/domain on the token\\"); return; }\\n'
    '                    }\\n'
) + PIN_TAIL

INNER_CHECK = r'''
const fs=require("fs"),vm=require("vm");const s=fs.readFileSync(process.argv[1],"utf8");
const at=s.indexOf("MCM_CONF_MEMBER_CTL");if(at<0){console.error("marker missing");process.exit(2)}
const open=s.lastIndexOf('eval("',at);if(open<0){console.error("no eval( before the marker");process.exit(2)}
let i=open+6,end=-1;for(;i<s.length;i++){if(s[i]==="\\"){i++;continue}if(s[i]==='"'){end=i;break}}
if(end<0){console.error("unterminated module string");process.exit(2)}
const inner=vm.runInNewContext('("'+s.slice(open+6,end)+'")');
new vm.Script(inner,{filename:"socket-api-module.js"});
if(!inner.includes('event === "conf-member-control"')){console.error("the stamp is not in the evaluated source");process.exit(2)}
console.log("inner module compiles ("+inner.length+" chars) and carries the stamp");
'''


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    bundle = args[0] if args else BUNDLE_DEFAULT
    with io.open(bundle, encoding="utf-8") as handle:
        src = handle.read()
    if MARKER in src:
        print("already applied - %s already carries %s" % (bundle, MARKER))
        return
    out = src
    for label, old, new in (("relay list", LIST_OLD, LIST_NEW), ("stamp", PIN_OLD, PIN_NEW)):
        if out.count(old) != 1:
            raise SystemExit("ABORT: anchor '%s' matched %d times, need exactly 1 - nothing written" % (label, out.count(old)))
        out = out.replace(old, new, 1)
    if "MCM_TAKE_CALL" not in src:
        raise SystemExit("ABORT: this bundle has no MCM_TAKE_CALL stamp, so it is not the build this was written against - nothing written")
    if check_only:
        print("check OK - both anchors match exactly once; would add %d bytes to %s" % (len(out) - len(src), bundle))
        return
    backup = "%s.bak-confctl-%s" % (bundle, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(bundle, backup)
    with io.open(bundle, "w", encoding="utf-8") as handle:
        handle.write(out)
    for cmd in (["node", "--check", bundle], ["node", "-e", INNER_CHECK, bundle]):
        verdict = subprocess.run(cmd, capture_output=True, text=True)
        if verdict.returncode != 0:
            shutil.copy2(backup, bundle)
            raise SystemExit("ABORT: %s failed, the backup was restored.\n%s" % (" ".join(cmd[:2]), (verdict.stderr or verdict.stdout)[-600:]))
        if verdict.stdout.strip():
            print("  " + verdict.stdout.strip())
    print("patched %s (+%d bytes). Backup: %s" % (bundle, len(out) - len(src), backup))
    print("Restart to load it (pm2 restart socket-api) - every browser socket reconnects; pick a quiet moment.")


if __name__ == "__main__":
    main()
