#!/usr/bin/env python3
"""PWG-3 - the four tenant-api routes that no middleware reaches.

THE ROUTES, from the live bytes of /var/www/prod/tenant-api/dist on
104.194.8.181, 21 Sep 2026 (routers/api.js md5 aeb73ddae0b79504cbbef0cb0e0af088):

    api.js:134  POST /api/v1/ai/agent-data
    api.js:176  POST /api/v1/webhook/send-voicemail
    api.js:177  POST /api/v1/webhook/voicemail/send-email
    api.js:218  POST /api/v1/tenant/company-list

Control that this is a real absence: the same file registers 102 other routes
WITH TenantAuthMiddleware, so the sweep finds the guard when it is there.

WHY patch_tenant_internal_auth.py DOES NOT COVER THESE

That package patches the BODY of middlewares/TenantAuthMiddleware.js. It only
reaches a route that already names that middleware. These four do not. Its own
notes say exactly that for the two /webhook/* routes ("NO middleware at all -
not even this one ... separate change, separate owner") and do not mention
/ai/agent-data or /tenant/company-list at all. After that package lands, all
four are still open. This patcher is that separate change.

WHAT THEY ACTUALLY DO - two of them are cross-tenant READS, not writes

An earlier note of mine called all four "writes" because all four are POSTs.
That was classification by HTTP verb, which is not the same as effect:

  * POST /api/v1/tenant/company-list takes `tenantDbName` - an ARRAY of
    database names - straight from the body, opens a connection to each
    (UserRepository.js:94-108) and returns {dbName, company_uuid, hasCalls} for
    every one. It is a cross-tenant disclosure oracle: name any tenant database
    and learn that tenant's company_uuid and whether it has call history. It
    writes nothing.
  * POST /api/v1/ai/agent-data reads `x-db-name` from the headers - which
    tenant-api trusts without proof - and returns that tenant's AI agent
    configuration. Also a read, also cross-tenant.
  * The two /webhook/* routes send voicemail notifications and email.

So the severity of the first two is disclosure, not tampering. Both still
belong behind the internal credential.

CHAIN POSITION

  middlewares/TenantAuthMiddleware.js   patch_tenant_internal_auth.py  (NOT this file)
  routers/api.js                        THIS patcher only, today.
                                        Another builder touched api.js on
                                        19 Sep (api.js.bak-agentcallseconds-
                                        20260919-145749); the md5 below is the
                                        post-that-change file read on 21 Sep.

The two patchers touch DIFFERENT FILES, so there is no ordering constraint
between them and no shared anchor. They do share PRIVATE_CALL_SECRET, which is
the point: one credential, not two.

ORDER: there is no caller to update first. These four routes have no caller in
any service on 181 (see README). Report mode is still the default.

USAGE
    python3 patch_tenant_public_write_guard.py            <tenant-api dist dir>
    python3 patch_tenant_public_write_guard.py --apply    <tenant-api dist dir>
    python3 patch_tenant_public_write_guard.py --rollback <tenant-api dist dir>
    --accept-md5 <hex>   accept one drifted file an operator has read

Without --apply this is a dry run and writes NOTHING under the target.
"""

import hashlib
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

MARKER = "MCM_PUBLIC_WRITE_GUARD_TENANT_V1"

MODULE_REL = "middlewares/PublicWriteGuard.js"
MODULE_SOURCE = pathlib.Path(__file__).resolve().parents[3] / "install" / "tenant-api" / "publicWriteGuard.js"

IMPORT_LINE = ('/*%s*/const PublicWriteGuard_1 = require("../middlewares/PublicWriteGuard");\n' % MARKER)

EXPECT_MD5 = {
    "routers/api.js": "aeb73ddae0b79504cbbef0cb0e0af088",
}

# Whole lines from the live file, so the replacement is block scoped.
ROUTES = [
    ('        this.router.post(`${this.path}/ai/agent-data`, this.ai.getAiAgentData);',
     "/api/v1/ai/agent-data"),
    ('        this.router.post(`${this.path}/webhook/send-voicemail`, this.report.sendVoicemail);',
     "/api/v1/webhook/send-voicemail"),
    ('        this.router.post(`${this.path}/webhook/voicemail/send-email`, this.report.sendEmailWebhook);',
     "/api/v1/webhook/voicemail/send-email"),
    ('        this.router.post(`${this.path}/tenant/company-list`, this.user.tenantCompanyList);',
     "/api/v1/tenant/company-list"),
]

IMPORT_ANCHOR = 'Object.defineProperty(exports, "__esModule", { value: true });\n'

INVARIANTS = [
    "TenantAuthMiddleware",
    "this.router.post",
]


def md5_bytes(data):
    return hashlib.md5(data).hexdigest()


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def node_check_text(text):
    scratch = tempfile.mkdtemp(prefix="tenantpwg-")
    try:
        candidate = os.path.join(scratch, "candidate.js")
        with open(candidate, "w", encoding="utf-8") as handle:
            handle.write(text)
        result = subprocess.run(["node", "--check", candidate], capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or result.stdout).strip()
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def guarded_line(anchor, route):
    """Insert the guard as the middleware argument before the handler."""
    head, sep, tail = anchor.rpartition(", ")
    if not sep:
        raise SystemExit("ABORT: cannot place the guard in %r" % anchor)
    return head + ', (0, PublicWriteGuard_1.PublicWriteGuard)("%s"), ' % route + tail


def rollback(root):
    print("PHASE 1: verifying every backup before anything is touched")
    plan = []
    problems = 0
    for rel in EXPECT_MD5:
        path = root / rel
        if not path.is_file():
            print("  MISSING: %s" % path)
            problems += 1
            continue
        if MARKER not in path.read_text():
            print("  %s does not carry %s; this patcher did not write it" % (path, MARKER))
            problems += 1
            continue
        backups = sorted(path.parent.glob(path.name + ".bak-tenantpwg-*"))
        if not backups:
            print("  NO BACKUP for %s" % path)
            problems += 1
            continue
        newest = backups[-1]
        if MARKER in newest.read_text():
            print("  %s already carries the marker; it is not a pre-patch file" % newest)
            problems += 1
            continue
        ok, why = node_check_text(newest.read_text())
        if not ok:
            print("  backup does not parse: %s (%s)" % (newest, why))
            problems += 1
            continue
        print("  ok: %s <- %s (backup md5 %s)" % (path, newest.name, md5(newest)))
        plan.append((path, newest))
    if problems:
        print("REFUSED: %d item(s) failed phase 1. NOTHING was written." % problems)
        return 3
    print("PHASE 2: restoring")
    for path, backup in plan:
        want = md5(backup)
        shutil.copy2(str(backup), str(path))
        got = md5(path)
        if want != got:
            print("REFUSED: restore of %s did not match the backup (%s != %s)" % (path, got, want))
            return 4
        print("restored %s (md5 %s)" % (path, got))
    module = root / MODULE_REL
    if module.is_file() and MARKER in module.read_text():
        module.unlink()
        print("removed %s (installed by this patcher)" % module)
    print("ROLLBACK COMPLETE. Reload to load the restored bytes (a deploy step).")
    return 0


def main():
    argv = sys.argv[1:]
    accepted = set()
    args = []
    i = 0
    while i < len(argv):
        token = argv[i]
        if token == "--accept-md5":
            i += 1
            if i < len(argv):
                accepted.add(argv[i].strip().lower())
        elif token.startswith("--accept-md5="):
            accepted.add(token.split("=", 1)[1].strip().lower())
        elif not token.startswith("--"):
            args.append(token)
        i += 1

    check_only = "--apply" not in argv
    if not args:
        raise SystemExit(
            "usage: patch_tenant_public_write_guard.py [--apply|--rollback] [--accept-md5 <hex>] <tenant-api dist dir>\n"
            "       without --apply this is a dry run and writes nothing"
        )

    root = pathlib.Path(args[0])
    if not root.is_dir():
        raise SystemExit("ABORT: not a directory: %s" % root)

    if "--rollback" in argv:
        return rollback(root)

    if not MODULE_SOURCE.is_file():
        raise SystemExit("ABORT: the guard module is missing: %s" % MODULE_SOURCE)
    module_text = MODULE_SOURCE.read_text()
    if MARKER not in module_text:
        raise SystemExit("ABORT: %s does not carry %s" % (MODULE_SOURCE, MARKER))

    rel = "routers/api.js"
    path = root / rel
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)
    source = path.read_text()
    seen = md5(path)
    print("file:   %s" % path)
    print("md5:    %s" % seen)

    planned = []
    if MARKER in source:
        print("        ALREADY APPLIED (marker present) - skipping")
    else:
        want = EXPECT_MD5[rel]
        if seen != want:
            if seen in accepted:
                print("        md5 differs from %s but was accepted by the operator" % want)
            else:
                print("ABORT (exit 3): %s is not a file this patcher was written for.\n"
                      "  expected md5 %s\n  found    md5 %s\n"
                      "  Re-read the live bytes, or pass --accept-md5 %s after reading them."
                      % (rel, want, seen, seen))
                return 3

        if source.count(IMPORT_ANCHOR) != 1:
            raise SystemExit("ABORT: the import anchor was found %d time(s), expected 1"
                             % source.count(IMPORT_ANCHOR))
        patched = source.replace(IMPORT_ANCHOR, IMPORT_ANCHOR + IMPORT_LINE, 1)

        for anchor, route in ROUTES:
            n = patched.count(anchor)
            if n != 1:
                raise SystemExit("ABORT: route anchor for %s found %d time(s), expected 1" % (route, n))
            patched = patched.replace(anchor, guarded_line(anchor, route), 1)

        if patched == source:
            raise SystemExit("ABORT: replacement produced no change")
        for inv in INVARIANTS:
            if source.count(inv) > patched.count(inv):
                raise SystemExit("ABORT: this patch removed %r; it must not" % inv)
        added = patched.count("PublicWriteGuard_1.PublicWriteGuard") - source.count("PublicWriteGuard_1.PublicWriteGuard")
        if added != len(ROUTES):
            raise SystemExit("ABORT: expected %d new guard references, got %d" % (len(ROUTES), added))
        planned.append((path, patched))
        print("        %d route(s) would be guarded" % len(ROUTES))

    module_path = root / MODULE_REL
    install_module = not (module_path.is_file() and md5_bytes(module_text.encode()) == md5(module_path))
    print("module: %s" % ("would be installed (md5 %s)" % md5_bytes(module_text.encode())
                          if install_module else "already present and identical"))

    if not planned and not install_module:
        print("Nothing to do - the target already carries the marker.")
        return 0

    if check_only:
        print("CHECK ONLY: %d file(s) would change, module install=%s. Nothing written."
              % (len(planned), install_module))
        return 0

    for p, patched in planned:
        ok, why = node_check_text(patched)
        if not ok:
            print("REFUSED: the patched %s does not parse. Nothing written.\n  %s" % (p.name, why))
            return 3
    ok, why = node_check_text(module_text)
    if not ok:
        print("REFUSED: the guard module does not parse. Nothing written.\n  %s" % why)
        return 3

    stamp = time.strftime("%Y%m%d-%H%M%S")
    if install_module:
        module_path.parent.mkdir(parents=True, exist_ok=True)
        if module_path.is_file():
            backup = module_path.with_name(module_path.name + ".bak-tenantpwg-" + stamp)
            shutil.copy2(str(module_path), str(backup))
            print("backup: %s" % backup)
        module_path.write_text(module_text)
        print("INSTALLED %s  md5: %s" % (MODULE_REL, md5(module_path)))
    for p, patched in planned:
        backup = p.with_name(p.name + ".bak-tenantpwg-" + stamp)
        shutil.copy2(str(p), str(backup))
        p.write_text(patched)
        print("backup: %s" % backup)
        print("PATCHED %s  new md5: %s" % (p.name, md5(p)))
    print("The guard is in REPORT mode until PUBLIC_WRITE_GUARD=enforce is set.")
    print("Rollback: patch_tenant_public_write_guard.py --rollback <dist dir>")
    return 0


if __name__ == "__main__":
    sys.exit(main())
