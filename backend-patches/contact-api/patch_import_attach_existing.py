#!/usr/bin/env python3
"""contact-api import worker: a number that is already a lead joins the list (16 Sep 2026).

"New lead list" -> "Type them in" and "Upload a file" both go through the
background importer (processContactFileOptimized, in the WORKER bundle
dist/src/queues/workers/index.js, which contact-api starts as a child).
For each row whose number already exists as a contact of the same kind, the
importer counted a duplicate and did nothing else - so the person was NOT put
in the list being built. The list showed "No leads found" although the upload
reported success. (The 14 Sep fix for this only covered the single-contact
upsert path, not this importer.)

Change: the existing contact's id is kept, and after the batch those contacts
get the list added to `groupMeta` ($addToSet, same company only). Nothing is
created twice and no other field changes. The upload summary gains
`attached` (how many existing people were put in the list).

Usage: python3 patch_import_attach_existing.py [--apply]
Then: pm2 restart contact-api   (the worker is its child and restarts with it)
"""

import hashlib
import shutil
import sys
import time

TARGET = "/var/www/prod/contact-api/dist/src/queues/workers/index.js"
MARKER = "MCM_IMPORT_ATTACH_V1"

EDITS = [
    (
        "keep the existing ids",
        '                    .select({ \\"contact.phone\\": 1 })\\n'
        '                    .lean();\\n'
        '                const existingPhones = new Set(existingRecords',
        '                    .select({ _id: 1, \\"contact.phone\\": 1 })\\n'
        '                    .lean();\\n'
        '                /* ' + MARKER + ': an existing person is put in the list, not just counted. */\\n'
        '                const existingIdsByKey = new Map();\\n'
        '                for (const doc of existingRecords) {\\n'
        '                    const key = CommonHelper_1.default.normalizePhoneForDuplicateCheck(doc && doc.contact && doc.contact.phone);\\n'
        '                    if (!key || !doc._id) continue;\\n'
        '                    if (!existingIdsByKey.has(key)) existingIdsByKey.set(key, []);\\n'
        '                    existingIdsByKey.get(key).push(doc._id);\\n'
        '                }\\n'
        '                const attachIds = [];\\n'
        '                const existingPhones = new Set(existingRecords',
    ),
    (
        "remember duplicates to attach",
        '                    if (phoneDedupKey && existingPhones.has(phoneDedupKey)) {\\n'
        '                        stats.duplicate++;\\n'
        '                        return false;\\n'
        '                    }',
        '                    if (phoneDedupKey && existingPhones.has(phoneDedupKey)) {\\n'
        '                        stats.duplicate++;\\n'
        '                        (existingIdsByKey.get(phoneDedupKey) || []).forEach((id) => attachIds.push(id));\\n'
        '                        return false;\\n'
        '                    }',
    ),
    (
        "attach before inserting",
        '                if (!toInsert.length) {\\n'
        '                    continue;\\n'
        '                }\\n'
        '                try {\\n'
        '                    const inserted = await ContactModel.insertMany(toInsert, {',
        '                if (attachIds.length && groupMeta.length) {\\n'
        '                    const attachResult = await ContactModel.updateMany({ _id: { $in: attachIds }, companyId }, { $addToSet: { groupMeta: { $each: groupMeta } } });\\n'
        '                    stats.attached = (stats.attached || 0) + attachIds.length;\\n'
        '                    console.log(`[import] ${attachIds.length} existing contact(s) put in list(s) ${groupMeta.map(String).join(\\",\\")} (modified ${(attachResult && attachResult.modifiedCount) || 0})`);\\n'
        '                }\\n'
        '                if (!toInsert.length) {\\n'
        '                    continue;\\n'
        '                }\\n'
        '                try {\\n'
        '                    const inserted = await ContactModel.insertMany(toInsert, {',
    ),
]


def patch(text):
    if MARKER in text:
        return text, "already applied"
    out = text
    for name, old, new in EDITS:
        n = out.count(old)
        if n != 1:
            raise SystemExit("REFUSING (%s): expected 1 anchor, found %d" % (name, n))
        out = out.replace(old, new, 1)
    if out.count(MARKER) != 1:
        raise SystemExit("REFUSING: marker count")
    return out, "patched"


def main():
    text = open(TARGET).read()
    out, state = patch(text)
    print("%s %s -> %s" % (state, hashlib.md5(text.encode()).hexdigest(), hashlib.md5(out.encode()).hexdigest()))
    if patch(out)[1] != "already applied":
        raise SystemExit("REFUSING: not idempotent")
    if "--apply" not in sys.argv:
        open("/tmp/contact-worker.attach.js", "w").write(out)
        print("dry run: /tmp/contact-worker.attach.js")
        return 0
    if state == "patched":
        backup = TARGET + ".bak-importattach-" + time.strftime("%Y%m%d-%H%M%S")
        shutil.copy2(TARGET, backup)
        open(TARGET, "w").write(out)
        print("installed (backup %s). NOW: pm2 restart contact-api" % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
