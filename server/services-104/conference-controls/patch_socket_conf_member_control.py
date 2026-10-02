#!/usr/bin/env python3
"""Let socket-api pass the conference roster controls on to the call manager.

    python3 patch_socket_conf_member_control.py <socket-api dist/src/index.js>

socket-api forwards a fixed list of browser call events to esl-manager over
NATS; `conf-member-control` (mute / hold / hang up one conference member) was
not on it, so every press on the roster timed out. This adds it, and stamps
the asker's extension and tenant from the verified login token - esl-manager
uses those to allow only the conference host, in their own tenant.

The file is a webpack development build (each module is a string inside
eval), so the anchors below are the escaped form of the source text. Each is
required exactly once; a second run changes nothing.
"""
import sys
from pathlib import Path

MARK = "MCM_CONF_MEMBER_CONTROL"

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


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    path = Path(sys.argv[1])
    text = path.read_text()
    if MARK in text:
        print("  socket-api: already applied")
        return
    for label, anchor in (("event list", LIST_OLD), ("token stamp", STAMP_ANCHOR)):
        count = text.count(anchor)
        if count != 1:
            raise SystemExit(f"{path}: expected exactly one anchor for {label}, found {count}")
    text = text.replace(LIST_OLD, LIST_NEW).replace(STAMP_ANCHOR, STAMP_ANCHOR + STAMP_ADD)
    path.write_text(text)
    print("  socket-api: applied")


if __name__ == "__main__":
    main()
