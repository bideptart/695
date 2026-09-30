#!/usr/bin/env python3
"""default-api: `supplied_by` on desk phones (audit row 6.2, Section 1 item 7).

Applies to the COMPILED dist on the API host (104.194.8.181):
    dist/lib/sipDeviceLogic.js
    dist/models/SipDevice.js
    dist/services/SipDeviceService.js
    dist/controllers/SipDeviceController.js
Mirrors the source edits of 14 Sep 2026 in mcm-repos/default-api (lib, model,
service, controller, migration 20260914110000-sip-devices-supplied-by.js).

What it adds
------------
A `supplied_by` column ("customer" = they brought the handset, the default;
"us" = we supplied it), added to the live table on first use by
ensureTable (information_schema check, then ALTER — idempotent), accepted by
/add, /bulk-add (column `supplied_by`) and /update, returned by every list,
forced to "customer" on /mine/add. A phone the customer brought provisions
exactly like one we shipped; the flag is inventory and invoice, not switch.

Apply / check
-------------
    python3 patch_sip_device_supplied_by.py --check [DIST_DIR]
    python3 patch_sip_device_supplied_by.py [DIST_DIR]
Idempotent, asserts every anchor exactly once per file, backs up each file to
<file>.bak-suppliedby-<stamp>, node --check's each result, refuses on drift.
Then: pm2 restart default-api (fork mode on 104: a short restart).
"""
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
MARKER = "/*MCM_SUPPLIED_BY_V1*/"

LOGIC = [
    (
        '    if (vendor && exports.VENDORS_NEEDING_SERIAL.includes(vendor) && !text(input.serial_number, 64)) {\n'
        '        problems.push({ row, field: "serial_number", message: "Serial number is required for Grandstream phones. It is on the label next to the MAC." });\n'
        '    }\n',
        '    if (vendor && exports.VENDORS_NEEDING_SERIAL.includes(vendor) && !text(input.serial_number, 64)) {\n'
        '        problems.push({ row, field: "serial_number", message: "Serial number is required for Grandstream phones. It is on the label next to the MAC." });\n'
        '    }\n'
        '    const suppliedBy = (0, exports.normaliseSuppliedBy)(input.supplied_by);\n'
        '    if (suppliedBy === "invalid") {\n'
        '        problems.push({ row, field: "supplied_by", message: "Supplied by must be \\"customer\\" (they brought it) or \\"us\\" (we supplied it)." });\n'
        '    }\n',
    ),
    (
        '            serial_number: text(input.serial_number, 64),\n',
        '            serial_number: text(input.serial_number, 64),\n'
        '            supplied_by: suppliedBy === "invalid" ? "customer" : suppliedBy,\n',
    ),
    (
        'exports.BULK_COLUMNS = ["mac_address", "vendor", "model", "serial_number", "owner", "label", "site", "room_extension"];',
        MARKER + 'exports.SUPPLIED_BY_VALUES = ["customer", "us"];\n'
        'const normaliseSuppliedBy = (v) => {\n'
        '    const s = String(v !== null && v !== void 0 ? v : "").trim().toLowerCase();\n'
        '    if (!s || s === "customer" || s === "byod" || s === "own" || s === "theirs") return "customer";\n'
        '    if (s === "us" || s === "ours" || s === "vendor" || s === "supplied" || s === "purchased") return "us";\n'
        '    return "invalid";\n'
        '};\n'
        'exports.normaliseSuppliedBy = normaliseSuppliedBy;\n'
        'exports.BULK_COLUMNS = ["mac_address", "vendor", "model", "serial_number", "owner", "label", "site", "room_extension", "supplied_by"];',
    ),
    (
        '    serial_number: "serial_number",\n',
        '    serial_number: "serial_number",\n'
        '    supplied_by: "supplied_by",\n'
        '    suppliedby: "supplied_by",\n'
        '    supplied: "supplied_by",\n'
        '    byod: "supplied_by",\n',
    ),
]

MODEL = [
    (
        '    serial_number: { type: sequelize_1.DataTypes.STRING(64), allowNull: true },\n',
        '    serial_number: { type: sequelize_1.DataTypes.STRING(64), allowNull: true },\n'
        '    ' + MARKER + 'supplied_by: { type: sequelize_1.DataTypes.STRING(12), allowNull: false, defaultValue: "customer" },\n',
    ),
]

SERVICE = [
    (
        "  \\`serial_number\\` VARCHAR(64) NULL,\n",
        "  \\`serial_number\\` VARCHAR(64) NULL,\n"
        "  \\`supplied_by\\` VARCHAR(12) NOT NULL DEFAULT 'customer',\n",
    ),
    (
        '            tableReady = database_1.sequelize\n'
        '                .query(CREATE_TABLE_SQL)\n'
        '                .then(() => undefined)\n',
        '            tableReady = database_1.sequelize\n'
        '                .query(CREATE_TABLE_SQL)\n'
        '                .then(() => SipDeviceService.ensureSuppliedByColumn())\n'
        '                .then(() => undefined)\n',
    ),
    (
        '    /* ---------- reading ---------- */\n',
        '    ' + MARKER + '\n'
        '    static async ensureSuppliedByColumn() {\n'
        '        const [rows] = await database_1.sequelize.query("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = \'sip_devices\' AND COLUMN_NAME = \'supplied_by\'");\n'
        '        const first = Array.isArray(rows) ? rows[0] : rows;\n'
        '        if (Number(first && first.n) > 0) return;\n'
        '        await database_1.sequelize.query("ALTER TABLE `sip_devices` ADD COLUMN `supplied_by` VARCHAR(12) NOT NULL DEFAULT \'customer\'");\n'
        '    }\n'
        '    /* ---------- reading ---------- */\n',
    ),
    (
        '                        serial_number: item.value.serial_number,\n',
        '                        serial_number: item.value.serial_number,\n'
        '                        supplied_by: item.value.supplied_by,\n',
    ),
    (
        '            if (patch.serial_number !== undefined)\n',
        '            if (patch.supplied_by !== undefined) {\n'
        '                const suppliedBy = (0, sipDeviceLogic_1.normaliseSuppliedBy)(patch.supplied_by);\n'
        '                if (suppliedBy === "invalid") throw new SipDeviceError("Supplied by must be \\"customer\\" or \\"us\\".", 422);\n'
        '                changes.supplied_by = suppliedBy;\n'
        '            }\n'
        '            if (patch.serial_number !== undefined)\n',
    ),
    (
        '            serial_number: row.serial_number,\n            label: row.label,\n',
        '            serial_number: row.serial_number,\n'
        '            supplied_by: row.supplied_by === "us" ? "us" : "customer",\n'
        '            label: row.label,\n',
    ),
]

CONTROLLER = [
    (
        '                serial_number: body.serial_number,\n                label: body.label,\n',
        '                serial_number: body.serial_number,\n                label: body.label,\n'
        '                ' + MARKER + 'supplied_by: "customer",\n',
    ),
]

FILES = [
    ("lib/sipDeviceLogic.js", LOGIC),
    ("models/SipDevice.js", MODEL),
    ("services/SipDeviceService.js", SERVICE),
    ("controllers/SipDeviceController.js", CONTROLLER),
]


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    dist = args[0] if args else DEFAULT_DIST
    texts = {}
    state = set()
    for rel, edits in FILES:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            print("no such file:", path)
            return 2
        text = open(path, encoding="utf-8").read()
        if MARKER in text:
            for old, new in edits:
                if new not in text:
                    print("DRIFT in %s: marker present but an edit is missing" % rel)
                    return 3
            state.add("applied")
        else:
            for old, new in edits:
                n = text.count(old)
                if n != 1:
                    print("ANCHOR in %s found %d times (need 1): %r" % (rel, n, old[:70]))
                    return 3
            state.add("fresh")
        texts[rel] = text
    if state == {"applied"}:
        print("already applied:", dist)
        return 0
    if len(state) > 1:
        print("MIXED state: some files patched, some not — refusing")
        return 3
    if check:
        print("check ok: every anchor found once in all 4 files; not applied")
        return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    staged = []
    for rel, edits in FILES:
        text = texts[rel]
        for old, new in edits:
            text = text.replace(old, new, 1)
        tmp = os.path.join(dist, rel) + ".suppliedby.tmp.js"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(text)
        if subprocess.call(["node", "--check", tmp]) != 0:
            for t in staged:
                os.remove(t)
            os.remove(tmp)
            print("node --check failed on", rel, "- nothing changed")
            return 4
        staged.append(tmp)
    for rel, _e in FILES:
        path = os.path.join(dist, rel)
        shutil.copy2(path, "%s.bak-suppliedby-%s" % (path, stamp))
        os.replace(path + ".suppliedby.tmp.js", path)
        print("applied:", path)
    print("backups: *.bak-suppliedby-%s" % stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
