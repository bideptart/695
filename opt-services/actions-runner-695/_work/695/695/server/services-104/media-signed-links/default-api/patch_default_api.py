#!/usr/bin/env python3
"""Patch a default-api dist tree with MCM_MEDIA_SIGNED_LINKS_V1.

usage: patch_default_api.py <dist dir>

  routers/mediaRoute.js            Part 1: signed-link gate on the public direct route
  routers/tenantRoute.js           Part 2 D/E: RequirePermission on IVR upsert and greeting writes
  routers/callQueueRoute.js        Part 2 D: RequirePermission on queue save
  controllers/Tenant/TenantController.js   Part 2 F: storage quota on voice-upload-base64
  controllers/AuthController.js    Part 2 G: ai-bot-login needs the internal secret from loopback
  helpers/requestLogRedaction.js   a link's sig masked in its escaped/encoded forms too (plain form already was)
  helpers/mediaLinkToken.js        installed (shared signer/verifier)
  helpers/mcmSecurityRound.js      installed (the decisions above)

Anchors are exact substrings of the live dist of 16 Oct 2026, chosen so they
are the same before and after fix/media-path-traversal (MCM_MEDIA_PATH_FIX_V1)
and do not overlap any of that kit's anchors: either kit can go first. Every
anchor must appear exactly once or nothing is written. Refuses if already
patched.
"""
import os, shutil, sys

MARK = "MCM_MEDIA_SIGNED_LINKS_V1"
HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(os.path.dirname(HERE), "lib", "mediaLinkToken.js")
SEC = os.path.join(HERE, "mcmSecurityRound.js")


def die(msg):
    sys.stderr.write("patch_default_api: REFUSED - %s\n" % msg)
    sys.exit(1)


def once(text, anchor, where):
    n = text.count(anchor)
    if n != 1:
        die("anchor in %s found %d times, need exactly 1:\n    %s" % (where, n, anchor[:100]))


def sub(text, anchor, new, where):
    once(text, anchor, where)
    return text.replace(anchor, new, 1)


C = "/* " + MARK + " */"

FILES = {
    "route": "routers/mediaRoute.js",
    "tenant": "routers/tenantRoute.js",
    "queue": "routers/callQueueRoute.js",
    "tctrl": "controllers/Tenant/TenantController.js",
    "auth": "controllers/AuthController.js",
    "redact": "helpers/requestLogRedaction.js",
}
HELPERS = {"helpers/mediaLinkToken.js": LIB, "helpers/mcmSecurityRound.js": SEC}


def patch_media_route(t):
    t = sub(t, 'const PermissionGuard_1 = require("../middlewares/PermissionGuard");\n',
            'const PermissionGuard_1 = require("../middlewares/PermissionGuard");\n'
            + C + '\nconst mcmSecurityRound_1 = require("../helpers/mcmSecurityRound");\n', "mediaRoute requires")
    anchor = ('    const type = String((_b = (_a = request === null || request === void 0 ? void 0 : request.params) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : "");\n'
              '    if (DIRECT_PUBLIC_TYPES.has(type)) {\n')
    once(t, anchor, "directTypeGuard type line")
    first, second = anchor.split("\n", 1)
    t = t.replace(anchor, first + "\n"
                  + '    /* ' + MARK + ': a public fax / video link must carry a valid signature\n'
                  + '       (exp + sig) for that company, type and file - refused when present\n'
                  + '       but wrong or expired; when absent, refused in MEDIA_LINK_MODE=enforce\n'
                  + '       and logged in the grace "log" mode. */\n'
                  + '    if (DIRECT_PUBLIC_TYPES.has(type)) {\n'
                  + '        const __ml = mcmSecurityRound_1.directGate(request, type);\n'
                  + '        if (!__ml.ok) {\n'
                  + '            return response.status(__ml.status).json(__ml.body);\n'
                  + '        }\n'
                  + '    }\n'
                  + second, 1)
    return t


def patch_tenant_route(t):
    t = sub(t, 'const tenantRoute = express_1.default.Router();\n',
            'const tenantRoute = express_1.default.Router();\n'
            + C + '\n'
            '/* Greeting library writes need the role\'s settings.action.greeting.<verb>\n'
            '   box (the keys the Media Files screen already reads); IVR upserts need\n'
            '   phone_system_action.action.add / .edit, the shape every live tree has. */\n'
            'const __mcmSec = require("../helpers/mcmSecurityRound");\n'
            'const __mcmPG = require("../middlewares/PermissionGuard");\n'
            'const __mcmGreetPerm = (key) => (req, res, next) => (0, __mcmPG.RequirePermission)(key, __mcmSec.greetPermOpts())(req, res, next);\n'
            'const __mcmPhonePerm = (req, res, next) => (0, __mcmPG.RequirePermission)(__mcmSec.phoneSystemKey(req), __mcmSec.greetPermOpts())(req, res, next);\n',
            "tenantRoute router")
    routes = [
        ('tenantRoute.post("/greeting/create", AuthMiddleware_1.default, ',
         'tenantRoute.post("/greeting/create", AuthMiddleware_1.default, __mcmGreetPerm("settings.action.greeting.add"), '),
        ('tenantRoute.post("/greeting/update", AuthMiddleware_1.default, ',
         'tenantRoute.post("/greeting/update", AuthMiddleware_1.default, __mcmGreetPerm("settings.action.greeting.edit"), '),
        ('tenantRoute.post("/greeting/upload-v2", AuthMiddleware_1.default, ',
         'tenantRoute.post("/greeting/upload-v2", AuthMiddleware_1.default, __mcmGreetPerm("settings.action.greeting.add"), '),
        ('tenantRoute.post("/greeting/voice-upload-base64", AuthMiddleware_1.default, ',
         'tenantRoute.post("/greeting/voice-upload-base64", AuthMiddleware_1.default, __mcmGreetPerm("settings.action.greeting.add"), '),
        ('tenantRoute.delete("/greeting/delete", AuthMiddleware_1.default, ',
         'tenantRoute.delete("/greeting/delete", AuthMiddleware_1.default, __mcmGreetPerm("settings.action.greeting.delete"), '),
        ('tenantRoute.post("/ivr/upsert", AuthMiddleware_1.default, ',
         'tenantRoute.post("/ivr/upsert", AuthMiddleware_1.default, __mcmPhonePerm, '),
    ]
    for a, b in routes:
        t = sub(t, a, b, "tenantRoute " + a.split('"')[1])
    return t


def patch_queue_route(t):
    t = sub(t, 'const callQueue = new CallQueueControllerNew_1.default();\n',
            'const callQueue = new CallQueueControllerNew_1.default();\n'
            + C + '\n'
            '/* Saving a queue (its greetings included) needs phone_system_action.action.add\n'
            '   (new) or .edit (body.uuid) - the shape the live trees carry, not the\n'
            '   access.QUEUE.action.* shape of the commented-out block above. */\n'
            'const __mcmSec = require("../helpers/mcmSecurityRound");\n'
            'const __mcmPG = require("../middlewares/PermissionGuard");\n'
            'const __mcmPhonePerm = (req, res, next) => (0, __mcmPG.RequirePermission)(__mcmSec.phoneSystemKey(req), __mcmSec.greetPermOpts())(req, res, next);\n',
            "callQueueRoute router")
    t = sub(t, 'callQueueRoute.post("/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue.callQueueSave));',
            'callQueueRoute.post("/save", AuthMiddleware_1.default, __mcmPhonePerm, (0, responseHelper_1.catchErrors)(callQueue.callQueueSave));',
            "callQueueRoute /save")
    return t


def patch_tenant_controller(t):
    anchor = '                yield axios_1.default.put(signedUploadUrl, audioBuffer, {\n'
    return sub(t, anchor,
               '                ' + C + '\n'
               '                /* The same plan storage quota the /api/media/upload/url route applies:\n'
               '                   this route asked media-api for the URL itself and used to skip it. */\n'
               '                const __quota = yield require("../../helpers/mcmSecurityRound").storageGate({ companyUuid: company_uuid, uploadType: uploadType, mediaResult: mediaResult });\n'
               '                if (!__quota.ok) {\n'
               '                    return res.status(__quota.status).json(__quota.body);\n'
               '                }\n'
               + anchor, "greetingVoiceBase64Upload PUT")


def patch_auth_controller(t):
    anchor = ('                const requestedData = req === null || req === void 0 ? void 0 : req.body;\n'
              '                const { sessionId: uuid, token } = requestedData;\n')
    return sub(t, anchor,
               '                ' + C + '\n'
               '                /* Minting a token from body ids needs the internal secret, from a\n'
               '                   loopback peer, and not through nginx. */\n'
               '                const __gate = require("../helpers/mcmSecurityRound").aiBotGate(req);\n'
               '                if (!__gate.ok) {\n'
               '                    return res.status(__gate.status).json(__gate.body);\n'
               '                }\n'
               + anchor, "aiBotLogin body")


SIG_RX = open(os.path.join(os.path.dirname(HERE), "lib", "sig_rule_regex.txt"), encoding="utf-8").read().strip()


def sig_rule(mask_expr):
    """The extra RULES entry (same regex as lib/mediaLinkToken.js SIG_IN_TEXT)."""
    return ("    /* " + MARK + ": a media link's signature in its escaped and encoded\n"
            "       forms too (&amp;sig= \\u0026sig= %26sig%3D %3Fsig%3D); the plain form\n"
            "       is the rule above. exp stays visible: it is not a secret. */\n"
            '    { name: "a signed media link, escaped or encoded", run: (text) => (/sig/i.test(text) ? text.replace('
            + SIG_RX + ", `$1${" + mask_expr + "}`) : text) },\n")


SIG_RULE_DA = sig_rule("MASK")


def patch_redaction(t):
    anchor = '    { name: "a signed address", run: (text) => text.replace(SIGNED_ADDRESS_PAIR, `$1$2=${MASK}`) },\n'
    return sub(t, anchor, anchor + SIG_RULE_DA, "requestLogRedaction RULES")


def main():
    if len(sys.argv) != 2:
        die("usage: patch_default_api.py <dist dir>")
    dist = sys.argv[1]
    texts = {}
    for k, rel in FILES.items():
        p = os.path.join(dist, rel)
        if not os.path.isfile(p):
            die("missing file: %s" % p)
        texts[k] = open(p, encoding="utf-8").read()
        if MARK in texts[k]:
            die("already patched (%s in %s)" % (MARK, rel))
    for rel in HELPERS:
        if os.path.exists(os.path.join(dist, rel)):
            die("helper already present: %s" % rel)
    out = {
        "route": patch_media_route(texts["route"]),
        "tenant": patch_tenant_route(texts["tenant"]),
        "queue": patch_queue_route(texts["queue"]),
        "tctrl": patch_tenant_controller(texts["tctrl"]),
        "auth": patch_auth_controller(texts["auth"]),
        "redact": patch_redaction(texts["redact"]),
    }
    # all anchors found - now write
    for rel, src in HELPERS.items():
        shutil.copyfile(src, os.path.join(dist, rel))
    for k, rel in FILES.items():
        with open(os.path.join(dist, rel), "w", encoding="utf-8") as f:
            f.write(out[k])
    print("patch_default_api: 6 files patched, 2 helpers installed.")


main()
