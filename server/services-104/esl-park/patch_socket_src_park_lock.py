#!/usr/bin/env python3
"""Source patch for socket-api's SocketController.ts: lock Park to the
signed-in person.

    python3 patch_socket_src_park_lock.py <socket-api source dir> --baseline
    python3 patch_socket_src_park_lock.py <socket-api source dir>

socket-api runs on 695 as a webpack build of /root/UCAAS/mcm-repos/socket-api.
That source is one change behind the running build: the conference-controls
release (2 Oct 2026, MCM_CONF_ADD_REQUESTER / MCM_CONF_MEMBER_CONTROL) was
applied to the build only. So this works in two steps, both on a copy:

  --baseline  writes that conference change into the source, exactly as it is
              in the running build. apply-park-round3.sh builds this and
              requires it to match the running build module for module, which
              proves the source is the running code before anything is added.
  (default)   the baseline, plus MCM_PARK_LOCK: `park-call` takes the tenant
              and the extension from the verified token and is refused without
              them. Until now it forwarded both exactly as the browser sent
              them, so anyone could ask to park a colleague's call.

Applied once; re-running is a no-op.
"""
import sys
from pathlib import Path

EVENTS_OLD = '''            "call-transfer",
        ]) {'''
EVENTS_NEW = '''            "call-transfer",
            "conf-member-control",
        ]) {'''

TAKE_CALL_END = '''                        console.log(`[take-call] ${data.domain} ext ${data.value} takes ${data.uuid || data.sipCallId || "?"}`);
                    }
'''

CONFERENCE = '''                    /* MCM_CONF_ADD_REQUESTER: who asked to merge or add, from the token. New
                       fields only - the browser's own fields are left as they were. */
                    if (event === "add-call-conf") {
                        const u = (socket === null || socket === void 0 ? void 0 : socket.user) || {};
                        data.requester_extension = String(u.extension || "").trim();
                        data.requester_domain = String(u.domain || "").trim();
                    }
                    /* MCM_CONF_MEMBER_CONTROL: a conference member control names its asker from the
                       token, never from the browser; esl-manager allows only the host. */
                    if (event === "conf-member-control") {
                        const u = (socket === null || socket === void 0 ? void 0 : socket.user) || {};
                        data.requester_extension = String(u.extension || "").trim();
                        data.domain = String(u.domain || "").trim();
                        data.requested_by = u.uuid || u.user_uuid || u.userUuid || "";
                        if (!data.requester_extension || !data.domain) {
                            console.warn("[conf-member-control] refused: no extension/domain on the token");
                            return;
                        }
                    }
'''

PARK_LOCK = '''                    /* MCM_PARK_LOCK: Park acts on the asker's own call in the asker's own
                       tenant. Both come from the verified token; whatever the browser sent for
                       them is overwritten, and a socket without them is refused. esl-manager
                       finds the leg from the call ID AND this extension, so a colleague's call
                       cannot be named. */
                    if (event === "park-call") {
                        const u = (socket === null || socket === void 0 ? void 0 : socket.user) || {};
                        data.domain = String(u.domain || "").trim();
                        data.conferenceOwner = String(u.extension || "").trim();
                        data.requested_by = u.uuid || u.user_uuid || u.userUuid || "";
                        data.token_stamped = true;
                        if (!data.conferenceOwner || !data.domain) {
                            console.warn("[park] refused: no extension/domain on the token");
                            return;
                        }
                        console.log(`[park] ${data.domain} ext ${data.conferenceOwner} parks ${data.sipCallId || "?"} slot ${data.slot || "auto"}`);
                    }
'''


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        raise SystemExit(__doc__)
    baseline_only = "--baseline" in sys.argv
    path = Path(args[0]) / "src" / "controllers" / "SocketController.ts"
    text = path.read_text()

    if "MCM_CONF_MEMBER_CONTROL" not in text:
        for anchor in (EVENTS_OLD, TAKE_CALL_END):
            if text.count(anchor) != 1:
                raise SystemExit(f"{path}: expected one '{anchor.strip()[:60]}', found {text.count(anchor)}")
        text = text.replace(EVENTS_OLD, EVENTS_NEW).replace(TAKE_CALL_END, TAKE_CALL_END + CONFERENCE)
        print("conference baseline: applied")
    else:
        print("conference baseline: already in the source")

    if not baseline_only:
        if "MCM_PARK_LOCK" in text:
            print("park lock: already applied")
        else:
            anchor = CONFERENCE if CONFERENCE in text else TAKE_CALL_END
            text = text.replace(anchor, anchor + PARK_LOCK, 1)
            print("park lock: applied")
    path.write_text(text)


if __name__ == "__main__":
    main()
