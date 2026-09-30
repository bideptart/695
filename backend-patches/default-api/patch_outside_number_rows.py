#!/usr/bin/env python3
"""Outside-number rows can no longer be stored switched on without a number.

Applied to the COMPILED dist of default-api (production 104.194.8.181):
    dist/helpers/outsideNumberRows.js   (new file, compiled from src/helpers/outsideNumberRows.ts)
    dist/controllers/AuthController.js  (POST /api/update-user-setting, key=call_forwarding: the person's own save)
    dist/controllers/UserController.js  (POST /api/user/update: an admin saving somebody's Call Rules)

Why
---
users.call_forwarding.incoming_calls.device_options[] carries one "pstn" row
(the person's outside number). The switch rings it only when it is on AND has
7-15 digits; otherwise it skips it. On 10 Sep 2026 every live user's row was
stored ON with no number, so screens showed a live row that never rang. The
screen now says so, but older builds and the mobile app do not; so the rule
lives at the API: numbers stored as digits, a row on without a usable number
is switched off, unusable numbers cleared. Same code in the TypeScript source.

Usage
-----
    python3 patch_outside_number_rows.py --check [DIST_ROOT]
    python3 patch_outside_number_rows.py [DIST_ROOT]
Idempotent; every anchor asserted exactly once; dated backups; node --check.
"""
import io, os, shutil, subprocess, sys, time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
HELPER_REL = "helpers/outsideNumberRows.js"
HELPER_JS = '"use strict";\nvar __defProp = Object.defineProperty;\nvar __defProps = Object.defineProperties;\nvar __getOwnPropDesc = Object.getOwnPropertyDescriptor;\nvar __getOwnPropDescs = Object.getOwnPropertyDescriptors;\nvar __getOwnPropNames = Object.getOwnPropertyNames;\nvar __getOwnPropSymbols = Object.getOwnPropertySymbols;\nvar __hasOwnProp = Object.prototype.hasOwnProperty;\nvar __propIsEnum = Object.prototype.propertyIsEnumerable;\nvar __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;\nvar __spreadValues = (a, b) => {\n  for (var prop in b || (b = {}))\n    if (__hasOwnProp.call(b, prop))\n      __defNormalProp(a, prop, b[prop]);\n  if (__getOwnPropSymbols)\n    for (var prop of __getOwnPropSymbols(b)) {\n      if (__propIsEnum.call(b, prop))\n        __defNormalProp(a, prop, b[prop]);\n    }\n  return a;\n};\nvar __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));\nvar __export = (target, all) => {\n  for (var name in all)\n    __defProp(target, name, { get: all[name], enumerable: true });\n};\nvar __copyProps = (to, from, except, desc) => {\n  if (from && typeof from === "object" || typeof from === "function") {\n    for (let key of __getOwnPropNames(from))\n      if (!__hasOwnProp.call(to, key) && key !== except)\n        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });\n  }\n  return to;\n};\nvar __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);\nvar outsideNumberRows_exports = {};\n__export(outsideNumberRows_exports, {\n  OUTSIDE_NUMBER_MAX_DIGITS: () => OUTSIDE_NUMBER_MAX_DIGITS,\n  OUTSIDE_NUMBER_MIN_DIGITS: () => OUTSIDE_NUMBER_MIN_DIGITS,\n  normaliseForwardingRows: () => normaliseForwardingRows,\n  outsideNumberDigits: () => outsideNumberDigits\n});\nmodule.exports = __toCommonJS(outsideNumberRows_exports);\nconst OUTSIDE_NUMBER_MIN_DIGITS = 7;\nconst OUTSIDE_NUMBER_MAX_DIGITS = 15;\nfunction outsideNumberDigits(value) {\n  const digits = String(value != null ? value : "").replace(/\\D/g, "");\n  return digits.length >= OUTSIDE_NUMBER_MIN_DIGITS && digits.length <= OUTSIDE_NUMBER_MAX_DIGITS ? digits : "";\n}\nconst isOn = (status) => status === true || status === 1 || status === "1" || status === "true";\nfunction normaliseForwardingRows(callForwarding) {\n  const changed = [];\n  if (!callForwarding || typeof callForwarding !== "object" || Array.isArray(callForwarding)) {\n    return { value: callForwarding, changed };\n  }\n  const incoming = callForwarding.incoming_calls;\n  if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.device_options)) {\n    return { value: callForwarding, changed };\n  }\n  const rows = incoming.device_options.map((row) => {\n    if (!row || typeof row !== "object" || String(row.type) !== "pstn") return row;\n    const raw = row.number;\n    const digits = outsideNumberDigits(raw);\n    const next = __spreadValues({}, row);\n    if (digits) {\n      if (String(raw) !== digits) {\n        next.number = digits;\n        changed.push(`outside number stored as digits (${digits})`);\n      }\n      return next;\n    }\n    if (raw !== void 0 && raw !== null && String(raw).trim() !== "") {\n      next.number = "";\n      changed.push("outside number was not dialable (7 to 15 digits) and was cleared");\n    }\n    if (isOn(row.status)) {\n      next.status = false;\n      changed.push("outside-number row switched off: it has no number to ring");\n    }\n    return next;\n  });\n  if (changed.length === 0) {\n    return { value: callForwarding, changed };\n  }\n  return {\n    value: __spreadProps(__spreadValues({}, callForwarding), {\n      incoming_calls: __spreadProps(__spreadValues({}, incoming), { device_options: rows })\n    }),\n    changed\n  };\n}\n// Annotate the CommonJS export names for ESM import in node:\n0 && (module.exports = {\n  OUTSIDE_NUMBER_MAX_DIGITS,\n  OUTSIDE_NUMBER_MIN_DIGITS,\n  normaliseForwardingRows,\n  outsideNumberDigits\n});\n'

AUTH_REL = "controllers/AuthController.js"
AUTH_REQ_OLD = 'const notificationSettings_1 = require("../helpers/notificationSettings");\n'
AUTH_REQ_NEW = AUTH_REQ_OLD + 'const outsideNumberRows_1 = require("../helpers/outsideNumberRows");\n'
AUTH_BLOCK_OLD = ('                if (key === "call_forwarding") {\n'
                  '                    let defaultCallerId = (_a = value === null || value === void 0 ? void 0 : value.outgoing_calls) === null || _a === void 0 ? void 0 : _a.default_caller_id;\n')
AUTH_BLOCK_NEW = ('                if (key === "call_forwarding") {\n'
                  '                    // Outside-number rows: digits only, never "on" without a number (helpers/outsideNumberRows.js).\n'
                  '                    const normalised = (0, outsideNumberRows_1.normaliseForwardingRows)(value);\n'
                  '                    if (normalised.changed.length > 0) {\n'
                  '                        requestData.value = normalised.value;\n'
                  '                    }\n'
                  '                    let defaultCallerId = (_a = requestData.value === null || requestData.value === void 0 ? void 0 : requestData.value.outgoing_calls) === null || _a === void 0 ? void 0 : _a.default_caller_id;\n')
AUTH_UPDATE_OLD = ('                yield User_1.default.update({\n'
                   '                    [key]: value,\n'
                   '                }, {\n')
AUTH_UPDATE_NEW = ('                yield User_1.default.update({\n'
                   '                    [key]: requestData.value,\n'
                   '                }, {\n')
AUTH_DESTRUCTURE = 'const { key, value } = requestData;'

USER_REL = "controllers/UserController.js"
USER_REQ_OLD = 'const removalRouting_1 = require("../helpers/removalRouting");\n'
USER_REQ_NEW = USER_REQ_OLD + 'const outsideNumberRows_1 = require("../helpers/outsideNumberRows");\n'
USER_BLOCK_OLD = ('            if (call_forwarding) {\n'
                  '                obj["call_forwarding"] = call_forwarding;\n'
                  '            }\n')
USER_BLOCK_NEW = ('            if (call_forwarding) {\n'
                  '                // Outside-number rows: digits only, never "on" without a number (helpers/outsideNumberRows.js).\n'
                  '                obj["call_forwarding"] = (0, outsideNumberRows_1.normaliseForwardingRows)(call_forwarding).value;\n'
                  '            }\n')
MARKER = "outsideNumberRows_1.normaliseForwardingRows"


def read(p):
    with io.open(p, "r", encoding="utf-8") as fh:
        return fh.read()


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    dist = args[0] if args else DIST_DEFAULT
    auth_p, user_p, helper_p = (os.path.join(dist, r) for r in (AUTH_REL, USER_REL, HELPER_REL))
    for p in (auth_p, user_p):
        if not os.path.isfile(p):
            raise SystemExit("ABORT: not found: %s" % p)
    auth, user = read(auth_p), read(user_p)
    todo = []
    if MARKER in auth:
        print("AuthController: already applied, no-op")
    else:
        for name, a in (("auth require", AUTH_REQ_OLD), ("auth block", AUTH_BLOCK_OLD), ("auth update", AUTH_UPDATE_OLD), ("auth destructure", AUTH_DESTRUCTURE)):
            if auth.count(a) != 1:
                raise SystemExit("ABORT: expected one %s anchor, found %d" % (name, auth.count(a)))
        if auth.index(AUTH_BLOCK_OLD) > auth.index(AUTH_UPDATE_OLD) or auth.index(AUTH_DESTRUCTURE) > auth.index(AUTH_BLOCK_OLD):
            raise SystemExit("ABORT: auth anchors out of order")
        new_auth = auth.replace(AUTH_REQ_OLD, AUTH_REQ_NEW, 1).replace(AUTH_BLOCK_OLD, AUTH_BLOCK_NEW, 1).replace(AUTH_UPDATE_OLD, AUTH_UPDATE_NEW, 1)
        todo.append((auth_p, new_auth))
    if MARKER in user:
        print("UserController: already applied, no-op")
    else:
        for name, a in (("user require", USER_REQ_OLD), ("user block", USER_BLOCK_OLD)):
            if user.count(a) != 1:
                raise SystemExit("ABORT: expected one %s anchor, found %d" % (name, user.count(a)))
        todo.append((user_p, user.replace(USER_REQ_OLD, USER_REQ_NEW, 1).replace(USER_BLOCK_OLD, USER_BLOCK_NEW, 1)))
    helper_needed = read(helper_p) != HELPER_JS if os.path.isfile(helper_p) else True
    if not todo and not helper_needed:
        print("already applied, no-op")
        return
    if check_only:
        print("check ok: %d controller file(s) would change, helper %s" % (len(todo), "would be written" if helper_needed else "already current"))
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backups = []
    for p, out in todo:
        b = "%s.bak-outsidenumber-%s" % (p, stamp); shutil.copy2(p, b); backups.append((p, b))
        with io.open(p, "w", encoding="utf-8") as fh:
            fh.write(out)
    if helper_needed:
        if os.path.isfile(helper_p):
            shutil.copy2(helper_p, "%s.bak-outsidenumber-%s" % (helper_p, stamp))
        with io.open(helper_p, "w", encoding="utf-8") as fh:
            fh.write(HELPER_JS)
    for p in [helper_p] + [p for p, _ in todo]:
        r = subprocess.run(["node", "--check", p], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if r.returncode != 0:
            for q, b in backups:
                shutil.copy2(b, q)
            raise SystemExit("ABORT: node --check failed on %s, controllers restored:\n%s" % (p, r.stderr.decode("utf-8", "replace")))
    print("applied. backups: %s" % ", ".join(b for _, b in backups))
    print("next: pm2 reload default-api   (cluster; reload, not restart)")


if __name__ == "__main__":
    main()
