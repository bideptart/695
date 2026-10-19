#!/usr/bin/env python3
"""MCM_SMART_LISTS_V1 - gateway part (default-api, dist/routers/contactRoute.js).

    python3 patch_gateway.py <dist/routers/contactRoute.js> --check
    python3 patch_gateway.py <dist/routers/contactRoute.js> --apply
    python3 patch_gateway.py <dist/routers/contactRoute.js> --revert

default-api forwards contact routes one by one (no wildcard), so the two new
contact-api routes need forwarders. One edit, right after the /group/delete
route (an original line, found exactly once). Mounted at /api/contact:

  POST /api/contact/group/smart/preview  AuthMiddleware (read only, like /group/list)
  POST /api/contact/group/smart/refresh  AuthMiddleware + contact.action.edit
                                         (shadow mode, same as /group/upsert)

Each forwards the body to contact-api exactly like the /blocked/* forwarders
(ContactApiService.callContactApi, the caller's identity in the headers) and
passes contact-api's status and body back; errors go through catchErrors.
"""
import sys
from pathlib import Path

MARK = "MCM_SMART_LISTS_V1"

ANCHOR = (
    'contactRoute.post("/group/delete", AuthMiddleware_1.default, '
    '(0, PermissionGuard_1.RequirePermission)(`${CONTACTS}.delete`, shadow), '
    '(0, responseHelper_1.catchErrors)(groupDelete));\n'
)


def forwarder(action, guard):
    return (
        'contactRoute.post("/group/smart/' + action + '", AuthMiddleware_1.default, ' + guard
        + '(0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {\n'
        '    const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/group/smart/' + action + '", "POST", request.body, request.auth);\n'
        '    return response.status((apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.status) || 200).json(apiResponse.data);\n'
        '})));\n'
    )


INSERT = (
    '/* ' + MARK + ': smart lists - preview a rule (read only) and refresh a list\'s members; contact-api owns both. */\n'
    + forwarder("preview", "")
    + forwarder("refresh", "(0, PermissionGuard_1.RequirePermission)(`${CONTACTS}.edit`, shadow), ")
    + '/* /' + MARK + ' */\n'
)
NEW = ANCHOR + INSERT

REQUIRED = [
    'const ContactApiService_1 = require("../services/ContactApiService");',
    'const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));',
    'const responseHelper_1 = require("../helpers/responseHelper");',
    'const PermissionGuard_1 = require("../middlewares/PermissionGuard");',
    'const CONTACTS = "contact.action";',
    'const shadow = { mode: "report" };',
    'var __awaiter = ',
    'exports.default = contactRoute;',
]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, mode = Path(sys.argv[1]), sys.argv[2]
    text = path.read_text(encoding="utf-8")

    if mode == "--revert":
        if MARK not in text:
            print("contactRoute.js: not patched - nothing to revert")
            return 0
        if text.count(NEW) != 1:
            print("STOPPING: the inserted lines are not there exactly once - cannot take them out")
            return 1
        out = text.replace(NEW, ANCHOR, 1)
        if MARK in out:
            print("STOPPING: the marker is still present after taking the lines out")
            return 1
        path.write_text(out, encoding="utf-8")
        print("contactRoute.js: reverted (2 forwarders taken out)")
        return 0

    if MARK in text:
        print("contactRoute.js: already patched (%s present)" % MARK)
        return 1 if mode == "--apply" else 0
    n = text.count(ANCHOR)
    if n != 1:
        print("STOPPING: anchor (/group/delete route) found %d times, expected 1 - not the file this kit was written for" % n)
        return 1
    for r in REQUIRED:
        if r not in text:
            print("STOPPING: expected line not in contactRoute.js: %s" % r)
            return 1
    if "/group/smart/" in text:
        print("STOPPING: contactRoute.js already has /group/smart/ routes from somewhere else")
        return 1
    if mode == "--check":
        print("contactRoute.js: anchor found once - --apply would add 2 forwarders after /group/delete")
        return 0
    path.write_text(text.replace(ANCHOR, NEW, 1), encoding="utf-8")
    print("contactRoute.js: patched (2 forwarders)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
