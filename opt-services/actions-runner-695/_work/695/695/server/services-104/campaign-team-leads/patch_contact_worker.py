#!/usr/bin/env python3
"""MCM_CAMPAIGN_TEAM_LEADS_V1 - the import history row for a contact file, in
contact-api's queue WORKER bundle.

    python3 patch_contact_worker.py <worker-bundle> <helper-path> --check
    python3 patch_contact_worker.py <worker-bundle> <helper-path> --apply
    python3 patch_contact_worker.py <worker-bundle> <helper-path> --revert

The Leads page uploads through /api/contact/upload (gateway -> contact-api
contact/upload -> addContactCsvXlsxOptimized), which only queues the file
(job "process_v2"). The file is read by contact-api's worker, a separate
webpack bundle (dist/src/queues/workers/index.js) that contact-api spawns as
a child process, in ContactRepository.processContactFileOptimized. Two edits
there, in that one module:

    started at      const mcmImportStartedAt = new Date();
    finally         after the completion notice and before the temp file is
                    removed: logContactImport(...) - one import_log row in the
                    main database, never throws.

Nothing else in contact-api changes; its main bundle (index.js) is not
touched. Each anchor must occur exactly once inside that module; the module
is compiled (vm.Script) and the file checked with `node --check` before it is
written. --revert takes exactly these edits out.
"""
import json
import os
import subprocess
import sys
import tempfile

MARK = "MCM_CAMPAIGN_TEAM_LEADS_V1"
MODULE = "./src/repositories/ContactRepository.ts"


def raw(s):
    return json.dumps(s, ensure_ascii=False)[1:-1]


def edits(helper):
    H = "require('" + helper + "')"
    M = "/* " + MARK + " */"
    E = []
    a = ("        const stats = { success: 0, fail: 0, duplicate: 0 };\n"
         "        let totalParsedRows = 0;\n")
    E.append(("contact upload: started at", a, a + "        const mcmImportStartedAt = new Date(); " + M + "\n"))
    a = ("        finally {\n"
         "            await notifyLeadProcessCompletion();\n"
         "            await fs_1.default.promises.unlink(filePath).catch(() => null);\n")
    E.append(("contact upload: import history row", a, (
        "        finally {\n"
        "            await notifyLeadProcessCompletion();\n"
        "            /* " + MARK + ": one row in the import history (never throws). */\n"
        "            try { await " + H + ".logContactImport({ filePath, userData, belongsTo, type, stats, startedAt: mcmImportStartedAt }, "
        "{ mainDB, getTenantDB: () => this.getTenantDBFromUser(userData), ObjectId: mongoose_1.Types.ObjectId }); } catch (mcmError) { }\n"
        "            await fs_1.default.promises.unlink(filePath).catch(() => null);\n")))
    return E


def module_span(text, name):
    head = '/***/ "' + name + '"'
    h = text.find(head)
    if h < 0 or text.find(head, h + 1) >= 0:
        return None
    e = text.find('eval("', h)
    i = e + len('eval(')
    j = i + 1
    while j < len(text):
        if text[j] == '\\':
            j += 2
            continue
        if text[j] == '"':
            break
        j += 1
    return i, j + 1


def checks(text):
    span = module_span(text, MODULE)
    if not span:
        return False, "module %s not found exactly once" % MODULE
    code = json.loads(text[span[0]:span[1]])
    probe = "new (require('vm').Script)(require('fs').readFileSync(0,'utf8'))"
    res = subprocess.run(["node", "-e", probe], input=code, capture_output=True, text=True)
    if res.returncode != 0:
        return False, "module does not compile: " + (res.stderr or "").strip()[:400]
    fd, tmp = tempfile.mkstemp(suffix=".js")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        res = subprocess.run(["node", "--check", tmp], capture_output=True, text=True)
    finally:
        os.unlink(tmp)
    if res.returncode != 0:
        return False, "file does not parse: " + (res.stderr or "").strip()[:400]
    return True, ""


def main():
    if len(sys.argv) != 4 or sys.argv[3] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, helper, mode = sys.argv[1], sys.argv[2], sys.argv[3]
    text = open(path, encoding="utf-8").read()
    plan = edits(helper)
    for name, anchor, replacement in plan:
        for line in replacement.split("\n"):
            if line not in anchor and ('"' in line or '\\' in line):
                print("BUG: edit %s inserts a double quote or backslash" % name)
                return 1
    if mode == "--revert":
        if MARK not in text:
            print("not patched (%s absent) - nothing to revert" % MARK)
            return 0
        new = text
        for name, anchor, replacement in plan:
            n = new.count(raw(replacement))
            if n != 1:
                print("STOPPING: edit '%s' found %d times, expected 1 - cannot take it out exactly" % (name, n))
                return 1
            new = new.replace(raw(replacement), raw(anchor), 1)
        if MARK in new:
            print("STOPPING: the marker is still present after taking the edits out")
            return 1
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(new)
        print("reverted %s (%d edits taken out)" % (path, len(plan)))
        return 0
    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    span = module_span(text, MODULE)
    if not span:
        print("STOPPING: %s is not in %s exactly once - not the worker this patch was written for" % (MODULE, path))
        return 1
    for name, anchor, _ in plan:
        r = raw(anchor)
        n = text.count(r)
        if n != 1:
            print("STOPPING: anchor '%s' found %d times, expected 1" % (name, n))
            return 1
        at = text.find(r)
        if not (span[0] <= at < span[1]):
            print("STOPPING: anchor '%s' is outside %s" % (name, MODULE))
            return 1
    new = text
    for _, anchor, replacement in plan:
        new = new.replace(raw(anchor), raw(replacement), 1)
    ok, err = checks(new)
    if not ok:
        print("STOPPING: " + err)
        return 1
    if mode == "--check":
        print("would patch %s: %d edits in %s, compiles and parses" % (path, len(plan), MODULE))
        return 0
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (%d edits, compiles and parses)" % (path, len(plan)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
