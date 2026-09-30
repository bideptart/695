#!/usr/bin/env python3
"""default-api: who a number belongs to, as columns (audit row 1.11, Section 1 item 14).

Applies to the COMPILED dist on the API host (104.194.8.181):
    dist/models/DIDNumber.js               owner_type / owner_uuid attributes; columns added on
                                           first use; hooks that derive them from the routing blob
                                           on every bulk update, save and bulk create
    dist/controllers/DID/DidController.js  the list returns owner_type / owner_uuid
Mirrors mcm-repos/default-api source of 14 Sep 2026 (lib/numberOwner.ts, models/DIDNumber.ts).

Vocabulary: person (EXTENSION or a direct assignment), group (DEPARTMENT), queue,
menu (IVR), ai, outside (PHONE), voicemail, none. The routing blob stays the
switch's source of truth; the columns follow it.

After applying + restart, run the one-off backfill:
    cd /var/www/prod/default-api && node /root/patches-staged/backfill_number_owner.js

Apply / check
-------------
    python3 patch_number_owner.py --check [DIST_DIR]
    python3 patch_number_owner.py [DIST_DIR]
Idempotent, asserts every anchor once, backs up, node --check's. Then pm2 restart default-api.
"""
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARKER = "/*MCM_NUMBER_OWNER_V1*/"

MODEL = [
    (
        "    deleted_at: {\n        type: sequelize_1.DataTypes.DATE,\n        allowNull: true,\n    },\n}, {\n    sequelize: database_1.sequelize,\n    modelName: \"DIDNumber\",",
        "    deleted_at: {\n        type: sequelize_1.DataTypes.DATE,\n        allowNull: true,\n    },\n"
        "    " + MARKER + "owner_type: {\n        type: sequelize_1.DataTypes.STRING(16),\n        allowNull: true,\n    },\n"
        "    owner_uuid: {\n        type: sequelize_1.DataTypes.STRING(36),\n        allowNull: true,\n    },\n"
        "}, {\n    sequelize: database_1.sequelize,\n    modelName: \"DIDNumber\",",
    ),
    (
        "exports.default = DIDNumber;\n",
        r'''const __mcmOwnerByRoute = { EXTENSION: "person", DEPARTMENT: "group", QUEUE: "queue", IVR: "menu", AI: "ai", PHONE: "outside", VOICEMAIL: "voicemail" };
const __mcmParse = (raw) => { if (!raw) return null; if (typeof raw === "object") return raw; try { return JSON.parse(String(raw)); } catch (e) { return null; } };
const __mcmOwnerFromRouting = (fca, user_uuid) => {
    const person = String(user_uuid == null ? "" : user_uuid).trim();
    if (person) return { owner_type: "person", owner_uuid: person };
    const parsed = __mcmParse(fca);
    const hours = parsed && parsed.call_handling ? parsed.call_handling.business_hours : null;
    const type = String((hours && hours.type) || "").trim().toUpperCase();
    const owner_type = __mcmOwnerByRoute[type] || "none";
    if (owner_type === "none") return { owner_type, owner_uuid: null };
    const value = String((hours && hours.value) || "").trim();
    return { owner_type, owner_uuid: value || null };
};
const __mcmOwnerForUpdate = (values) => {
    if (!values || typeof values !== "object") return null;
    const hasRouting = Object.prototype.hasOwnProperty.call(values, "forward_call_actions");
    const hasPerson = Object.prototype.hasOwnProperty.call(values, "user_uuid");
    if (!hasRouting && !hasPerson) return null;
    if (hasPerson && String(values.user_uuid == null ? "" : values.user_uuid).trim()) return { owner_type: "person", owner_uuid: String(values.user_uuid).trim() };
    if (hasRouting) return __mcmOwnerFromRouting(values.forward_call_actions, null);
    return { owner_type: "none", owner_uuid: null };
};
let __mcmOwnerColumnsReady = null;
const __mcmEnsureOwnerColumns = () => {
    if (!__mcmOwnerColumnsReady) {
        __mcmOwnerColumnsReady = (async () => {
            const [rows] = await database_1.sequelize.query("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'did_numbers' AND COLUMN_NAME = 'owner_type'");
            const first = Array.isArray(rows) ? rows[0] : rows;
            if (Number(first && first.n) > 0) return;
            await database_1.sequelize.query("ALTER TABLE `did_numbers` ADD COLUMN `owner_type` VARCHAR(16) NULL, ADD COLUMN `owner_uuid` VARCHAR(36) NULL");
        })().catch((error) => { __mcmOwnerColumnsReady = null; throw error; });
    }
    return __mcmOwnerColumnsReady;
};
DIDNumber.addHook("beforeBulkUpdate", async (options) => {
    const owner = __mcmOwnerForUpdate(options.attributes || {});
    if (!owner) return;
    await __mcmEnsureOwnerColumns();
    options.attributes = Object.assign({}, options.attributes || {}, owner);
    if (Array.isArray(options.fields)) { for (const f of ["owner_type", "owner_uuid"]) if (!options.fields.includes(f)) options.fields.push(f); }
});
DIDNumber.addHook("beforeSave", async (instance) => {
    await __mcmEnsureOwnerColumns();
    const owner = __mcmOwnerFromRouting(instance.forward_call_actions, instance.user_uuid);
    instance.owner_type = owner.owner_type; instance.owner_uuid = owner.owner_uuid;
});
DIDNumber.addHook("beforeBulkCreate", async (instances) => {
    await __mcmEnsureOwnerColumns();
    for (const instance of instances) { const owner = __mcmOwnerFromRouting(instance.forward_call_actions, instance.user_uuid); instance.owner_type = owner.owner_type; instance.owner_uuid = owner.owner_uuid; }
});
exports.__mcmOwnerFromRouting = __mcmOwnerFromRouting;
exports.__mcmOwnerForUpdate = __mcmOwnerForUpdate;
exports.default = DIDNumber;
''',
    ),
]
CTRL = [
    (
        '                    "forward_call_actions",\n                    "outgoing_call_recording",\n                    "user_uuid",\n                    "site_uuid",\n',
        '                    "forward_call_actions",\n                    "outgoing_call_recording",\n                    "user_uuid",\n                    "site_uuid",\n'
        '                    ' + MARKER + '"owner_type",\n                    "owner_uuid",\n',
    ),
]
FILES = [("models/DIDNumber.js", MODEL), ("controllers/DID/DidController.js", CTRL)]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    dist = args[0] if args else DEFAULT_DIST
    texts, states = {}, set()
    for rel, edits in FILES:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            print("no such file:", path)
            return 2
        text = open(path, encoding="utf-8").read()
        if MARKER in text:
            for _o, n in edits:
                if n not in text:
                    print("DRIFT in", rel)
                    return 3
            states.add("applied")
        else:
            for o, _n in edits:
                c = text.count(o)
                if c != 1:
                    print("ANCHOR in %s found %d times (need 1): %r" % (rel, c, o[:60]))
                    return 3
            states.add("fresh")
        texts[rel] = text
    if states == {"applied"}:
        print("already applied:", dist)
        return 0
    if len(states) > 1:
        print("MIXED state - refusing")
        return 3
    if check:
        print("check ok: every anchor found once in both files; not applied")
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    staged = []
    for rel, edits in FILES:
        text = texts[rel]
        for o, n in edits:
            text = text.replace(o, n, 1)
        tmp = os.path.join(dist, rel) + ".numberowner.tmp.js"
        open(tmp, "w", encoding="utf-8").write(text)
        if subprocess.call(["node", "--check", tmp]) != 0:
            for t in staged:
                os.remove(t)
            os.remove(tmp)
            print("node --check failed on", rel)
            return 4
        staged.append(tmp)
    for rel, _e in FILES:
        path = os.path.join(dist, rel)
        shutil.copy2(path, "%s.bak-numberowner-%s" % (path, stamp))
        os.replace(path + ".numberowner.tmp.js", path)
        print("applied:", path)
    print("backups: *.bak-numberowner-%s" % stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
