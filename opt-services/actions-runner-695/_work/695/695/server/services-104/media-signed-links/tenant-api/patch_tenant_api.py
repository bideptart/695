#!/usr/bin/env python3
"""Patch tenant-api dist with MCM_MEDIA_SIGNED_LINKS_V1 (Part 2 F, phantom success).

usage: patch_tenant_api.py <dist dir>

IvrFilesRepository.createGreeting catches a failed insert and returns null;
the controller still answered 200 "saved successfully". Now a null result
answers 422 (a 4xx, so default-api's tenant circuit breaker does not count it
as an outage) and default-api passes the status on.
"""
import os, sys

MARK = "MCM_MEDIA_SIGNED_LINKS_V1"
REL = "controllers/IvrFilesController.js"


def die(msg):
    sys.stderr.write("patch_tenant_api: REFUSED - %s\n" % msg)
    sys.exit(1)


def main():
    if len(sys.argv) != 2:
        die("usage: patch_tenant_api.py <dist dir>")
    p = os.path.join(sys.argv[1], REL)
    if not os.path.isfile(p):
        die("missing file: %s" % p)
    t = open(p, encoding="utf-8").read()
    if MARK in t:
        die("already patched")
    anchor = ('                const result = await IvrFilesRepository_1.IvrFilesRepository.createGreeting(tenantDbName, tenantUserUuid, ivrFiles);\n')
    n = t.count(anchor)
    if n != 1:
        die("createGreeting anchor found %d times, need 1" % n)
    t = t.replace(anchor, anchor +
                  '                /* ' + MARK + ': the repository returns null when the insert failed. */\n'
                  '                if (result === null || result === undefined) {\n'
                  '                    return response.status(422).send(new ResponseModel_1.ResponseModel({\n'
                  '                        success: false,\n'
                  '                        error: { message: "The greeting could not be saved. Nothing was added; please try again." },\n'
                  '                    }));\n'
                  '                }\n', 1)
    with open(p, "w", encoding="utf-8") as f:
        f.write(t)
    print("patch_tenant_api: IvrFilesController.js patched.")


main()
