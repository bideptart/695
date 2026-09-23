#!/usr/bin/env python3
"""Patch the deployed ESL bundle's conference-member authorization guard.

The original guard compared the *target* member's SIP domain with the tenant
domain.  External PSTN participants use the carrier domain, so every mute,
hold, or remove request for them was rejected.  Authorization belongs to the
authenticated requester: that person's extension must be a member of this
conference under the requested tenant domain.  Once that is true, the agent
may control another member in the same conference, including a PSTN member.
"""
from pathlib import Path
import argparse
import os
import tempfile


OLD = '''const dom=String(r.domain||"").trim();if(!dom)return no("no-tenant-on-request");if(String(m.domain||"").trim()!==dom)return no("wrong-tenant");const who=__mcmConfCtl.norm(r.requested_extension);if(!who)return no("no-requester-on-request");const inIt=list.some(x=>x&&(__mcmConfCtl.norm(x.userNumber)===who||__mcmConfCtl.norm(x.userName)===who));if(!inIt)return no("requester-not-in-conference");'''

NEW = '''const dom=String(r.domain||"").trim();if(!dom)return no("no-tenant-on-request");const who=__mcmConfCtl.norm(r.requested_extension);if(!who)return no("no-requester-on-request");const requester=list.find(x=>x&&String(x.domain||"").trim()===dom&&(__mcmConfCtl.norm(x.userNumber)===who||__mcmConfCtl.norm(x.userName)===who));if(!requester)return no("requester-not-in-conference");'''


def patch_text(text):
    old_count = text.count(OLD)
    new_count = text.count(NEW)
    if old_count == 0 and new_count == 1:
        return text, False
    if old_count != 1 or new_count != 0:
        raise RuntimeError(
            "expected one old guard or one new guard; found old=%d new=%d"
            % (old_count, new_count)
        )
    return text.replace(OLD, NEW, 1), True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("bundle")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    path = Path(args.bundle)
    original = path.read_text(encoding="utf-8")
    updated, changed = patch_text(original)
    if args.check:
        print("would-change" if changed else "already-patched")
        return
    if changed:
        original_mode = path.stat().st_mode
        fd, temporary_name = tempfile.mkstemp(
            prefix=".%s." % path.name,
            suffix=".mcm-new",
            dir=str(path.parent),
        )
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as temporary:
                temporary.write(updated)
                temporary.flush()
                os.fsync(temporary.fileno())
            os.chmod(temporary_name, original_mode)
            os.replace(temporary_name, path)
        finally:
            if os.path.exists(temporary_name):
                os.unlink(temporary_name)
        print("patched")
    else:
        print("already-patched")


if __name__ == "__main__":
    main()
