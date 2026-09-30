#!/usr/bin/env python3
"""Duty routes: tighter request validation (schemas/queue agentDutyValidation
and agentDutyListValidation). user_uuid / user_uuids must be uuids (36
characters, 8-4-4-4-12 hex); reason_id is a slug (letters, digits, . _ -; 64
max); reason stays at 50 characters. Before this an object or any string
reached the repository as a target. Same change as source commit on
feat/workday-stageA. Idempotent; matches the bundle's escaped module text.
    python3 patch_duty_validation.py /var/www/prod/campaign-api/dist/src/index.js
"""
import io, subprocess, sys, time

def esc(t):
    return t.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")

A = '''exports.agentDutyValidation = joi_1.default.object({
    action: joi_1.default.string().valid("start", "break", "end", "ready").required(),
    user_uuid: joi_1.default.string().trim().allow("", null),
    reason_id: joi_1.default.string().trim().max(64).allow("", null),
    reason: joi_1.default.string().trim().max(50).allow("", null),
    userDetail: joi_1.default.object().unknown(true).optional(),
});
exports.agentDutyListValidation = joi_1.default.object({
    user_uuids: joi_1.default.array().items(joi_1.default.string().trim()).max(1000).optional(),
    userDetail: joi_1.default.object().unknown(true).optional(),
});
'''
B = '''/* The duty routes. A person is named by the uuid the gateway issues (36
   characters, 8-4-4-4-12 hex); a reason id is the website's slug (letters,
   digits, - _ .) or a built-in such as "lunch" / "disconnect-timeout"; the
   reason itself is the 50-character label the chip shows. Anything else is
   refused here, before the repository sees it. */
exports.USER_UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
exports.REASON_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
exports.agentDutyValidation = joi_1.default.object({
    action: joi_1.default.string().valid("start", "break", "end", "ready").required(),
    user_uuid: joi_1.default.string().trim().pattern(exports.USER_UUID_PATTERN).allow("", null).messages({
        "string.pattern.base": "user_uuid must be a uuid",
    }),
    reason_id: joi_1.default.string().trim().max(64).pattern(exports.REASON_ID_PATTERN).allow("", null).messages({
        "string.pattern.base": "reason_id may hold letters, digits, dots, dashes and underscores only",
    }),
    reason: joi_1.default.string().trim().max(50).allow("", null),
    userDetail: joi_1.default.object().unknown(true).optional(),
});
exports.agentDutyListValidation = joi_1.default.object({
    user_uuids: joi_1.default.array().items(joi_1.default.string().trim().pattern(exports.USER_UUID_PATTERN).messages({
        "string.pattern.base": "user_uuids must hold uuids",
    })).max(1000).optional(),
    userDetail: joi_1.default.object().unknown(true).optional(),
});
'''
MARK = "exports.USER_UUID_PATTERN"

def main(path):
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("duty validation: already applied"); return 0
    ea = esc(A)
    if s.count(ea) != 1:
        print(f"duty validation: anchor found {s.count(ea)} times, expected 1; nothing written"); return 2
    bak = f"{path}.bak-dutyvalidation-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(s.replace(ea, esc(B)))
    subprocess.run(["node", "--check", path], check=True)
    print(f"applied; backup: {bak}"); return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "/var/www/prod/campaign-api/dist/src/index.js"))
