#!/usr/bin/env python3
"""Narrow compiled tenant-api patch for the recent-number picker.

Apply to dist/repositories/CallListRepository.js on 181 only after reviewing the
current file and creating a release backup. This changes one guard in
getPhoneCallList: self_only=true forces the existing ownCallsOnly filter before
both the grouped and detail queries. All normal report requests retain their
existing permission behavior. Idempotent and anchor checked.
"""
from pathlib import Path
import sys

MARKER = 'request && request.self_only === true'
OLD = 'if ((0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {'
NEW = f'if (({MARKER}) || (0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {{'


def apply(path: Path, check: bool):
    source = path.read_text()
    method = source.find('static async getPhoneCallList(')
    next_method = source.find('static async ', method + 20)
    guard = source.find(OLD, method)
    if method < 0:
        raise SystemExit('getPhoneCallList is missing')
    if source.find(MARKER, method, next_method if next_method > 0 else len(source)) >= 0:
        print('ALREADY APPLIED')
        return
    if guard < method or (next_method > 0 and guard > next_method):
        raise SystemExit('Guard differs; inspect runtime file before applying')
    if check:
        print('READY: one guard in getPhoneCallList will be narrowed')
        return
    path.write_text(source[:guard] + NEW + source[guard + len(OLD):])
    print('APPLIED: self_only forces authenticated ownCallsOnly filter')


if __name__ == '__main__':
    args = sys.argv[1:]
    check = '--check' in args
    args = [arg for arg in args if arg != '--check']
    if len(args) != 1:
        raise SystemExit('Usage: patch_recent_calls_self_only_runtime.py [--check] <CallListRepository.js>')
    apply(Path(args[0]), check)
