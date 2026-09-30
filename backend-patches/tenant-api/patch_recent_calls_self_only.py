#!/usr/bin/env python3
"""Require the authenticated caller's extension for the optional recent-call picker query.

Apply to the tenant-api source checkout on 215, then build/deploy that service
through the approved release process before releasing the frontend picker.
This flag only narrows the existing endpoint; requests without it keep their
current report permissions. It is safe to run twice.
"""
from pathlib import Path
import sys

MARKER = 'request?.self_only === true || '
OLD = 'if (resolveCallLogScope(parsedPermission, authUser) === "own") {'
NEW = f'if ({MARKER}resolveCallLogScope(parsedPermission, authUser) === "own") {{'
TYPE_ANCHOR = 'export interface CallListRequest {\n'
TYPE_ADD = 'export interface CallListRequest {\n    /** Restrict this request to the authenticated agent, even for administrators. */\n    self_only?: boolean;\n'


def apply(root: Path, check: bool):
    repo = root / 'src/repositories/CallListRepository.ts'
    interface = root / 'src/interfaces/CallListRequest.ts'
    source = repo.read_text()
    types = interface.read_text()
    if source.count(MARKER) == 1 and types.count('self_only?: boolean;') == 1:
        print('ALREADY APPLIED')
        return
    method = source.find('public static async getPhoneCallList(')
    guard = source.find(OLD, method)
    next_method = source.find('public static async ', method + 20)
    if method < 0 or guard < method or (next_method > 0 and guard > next_method) or types.count(TYPE_ANCHOR) != 1:
        raise SystemExit('Source anchor differs; review tenant-api before applying')
    if check:
        print('READY: one repository guard and one interface declaration')
        return
    repo.write_text(source[:guard] + NEW + source[guard + len(OLD):])
    interface.write_text(types.replace(TYPE_ANCHOR, TYPE_ADD, 1))
    print('APPLIED: self_only forces existing ownCallsOnly(authUser.extension) filter')


if __name__ == '__main__':
    args = sys.argv[1:]
    check = '--check' in args
    args = [arg for arg in args if arg != '--check']
    if len(args) != 1:
        raise SystemExit('Usage: patch_recent_calls_self_only.py [--check] <tenant-api source root>')
    apply(Path(args[0]), check)
