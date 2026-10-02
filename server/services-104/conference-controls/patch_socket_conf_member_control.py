#!/usr/bin/env python3
"""Let socket-api pass the conference roster controls on to the call manager.

    python3 patch_socket_conf_member_control.py <socket-api dist/src/index.js>

socket-api forwards a fixed list of browser call events to esl-manager over
NATS. Two edits, each applied once and marked:

  1. MCM_CONF_MEMBER_CONTROL (round 1): `conf-member-control` (mute / hold /
     hang up one conference member) joins the list, with the asker's
     extension and tenant stamped from the verified login token - esl-manager
     allows only the conference host, in their own tenant.
  2. MCM_CONF_ADD_REQUESTER (round 3): `add-call-conf` (merge, or add someone
     to a conference) carries requester_extension / requester_domain from the
     token too. They are new fields: nothing that reads add-call-conf today
     uses them, and esl-manager uses them to let a participant merge into the
     conference they are in, to name who added each person, and to refuse an
     add into another tenant's conference.

The file is a webpack development build (each module is a string inside
eval), so the anchors below are the escaped form of the source text. Each is
required exactly once; a second run changes nothing.
"""
import sys
from pathlib import Path

MARK = "MCM_CONF_MEMBER_CONTROL"
MARK_ADD = "MCM_CONF_ADD_REQUESTER"

LIST_OLD = '\\"call-transfer\\",\\n        ]) {'
LIST_NEW = '\\"call-transfer\\",\\n            \\"conf-member-control\\",\\n        ]) {'

STAMP_ANCHOR = (
    'console.log(`[take-call] ${data.domain} ext ${data.value} takes '
    '${data.uuid || data.sipCallId || \\"?\\"}`);\\n                    }\\n'
)
STAMP_ADD = (
    '                    /* ' + MARK + ': a conference member control names its asker from the\\n'
    '                       token, never from the browser; esl-manager allows only the host. */\\n'
    '                    if (event === \\"conf-member-control\\") {\\n'
    '                        const u = (socket === null || socket === void 0 ? void 0 : socket.user) || {};\\n'
    '                        data.requester_extension = String(u.extension || \\"\\").trim();\\n'
    '                        data.domain = String(u.domain || \\"\\").trim();\\n'
    '                        data.requested_by = u.uuid || u.user_uuid || u.userUuid || \\"\\";\\n'
    '                        if (!data.requester_extension || !data.domain) {\\n'
    '                            console.warn(\\"[conf-member-control] refused: no extension/domain on the token\\");\\n'
    '                            return;\\n'
    '                        }\\n'
    '                    }\\n'
)
ADD_STAMP = (
    '                    /* ' + MARK_ADD + ': who asked to merge or add, from the token. New\\n'
    '                       fields only - the browser\'s own fields are left as they were. */\\n'
    '                    if (event === \\"add-call-conf\\") {\\n'
    '                        const u = (socket === null || socket === void 0 ? void 0 : socket.user) || {};\\n'
    '                        data.requester_extension = String(u.extension || \\"\\").trim();\\n'
    '                        data.requester_domain = String(u.domain || \\"\\").trim();\\n'
    '                    }\\n'
)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    path = Path(sys.argv[1])
    text = path.read_text()

    if MARK in text:
        print("  socket-api conf-member-control: already applied")
    else:
        for label, anchor in (("event list", LIST_OLD), ("token stamp", STAMP_ANCHOR)):
            count = text.count(anchor)
            if count != 1:
                raise SystemExit(f"{path}: expected exactly one anchor for {label}, found {count}")
        text = text.replace(LIST_OLD, LIST_NEW).replace(STAMP_ANCHOR, STAMP_ANCHOR + STAMP_ADD)
        print("  socket-api conf-member-control: applied")

    if MARK_ADD in text:
        print("  socket-api add-call-conf requester: already applied")
    else:
        count = text.count(STAMP_ANCHOR)
        if count != 1:
            raise SystemExit(f"{path}: expected exactly one anchor for add-call-conf stamp, found {count}")
        text = text.replace(STAMP_ANCHOR, STAMP_ANCHOR + ADD_STAMP)
        print("  socket-api add-call-conf requester: applied")

    path.write_text(text)


if __name__ == "__main__":
    main()
