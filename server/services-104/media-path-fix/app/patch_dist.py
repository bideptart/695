#!/usr/bin/env python3
"""Patch a default-api dist tree with MCM_MEDIA_PATH_FIX_V1 (media path traversal).

usage: patch_dist.py <dist dir>

Anchors are exact substrings of today's live dist (16 Oct 2026). Every anchor
must appear exactly once or the script refuses and changes nothing. Refuses if
already patched. Installs helpers/mediaPathGuard.js from this kit.
"""
import sys, os, shutil

MARK = "MCM_MEDIA_PATH_FIX_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

def die(msg):
    sys.stderr.write("patch_dist: REFUSED - %s\n" % msg)
    sys.exit(1)

def once(text, anchor, where):
    n = text.count(anchor)
    if n != 1:
        die("anchor in %s found %d times, need exactly 1:\n    %s" % (where, n, anchor[:90]))

def main():
    if len(sys.argv) != 2:
        die("usage: patch_dist.py <dist dir>")
    dist = sys.argv[1]
    ctrl = os.path.join(dist, "controllers/Media/MediaController.js")
    rout = os.path.join(dist, "routers/mediaRoute.js")
    helper_dst = os.path.join(dist, "helpers/mediaPathGuard.js")
    helper_src = os.path.join(HERE, "mediaPathGuard.js")
    for p in (ctrl, rout):
        if not os.path.isfile(p):
            die("missing file: %s" % p)

    rtext = open(rout, encoding="utf-8").read()
    ctext = open(ctrl, encoding="utf-8").read()
    if MARK in rtext or MARK in ctext or os.path.exists(helper_dst):
        die("already patched (%s present or helper exists)" % MARK)

    # ---- helper ----
    shutil.copyfile(helper_src, helper_dst)

    # ---- MediaController.js ----
    once(ctext, 'const mediaOwnership_1 = require("../../helpers/mediaOwnership");', "MediaController requires")
    ctext = ctext.replace(
        'const mediaOwnership_1 = require("../../helpers/mediaOwnership");',
        'const mediaOwnership_1 = require("../../helpers/mediaOwnership");\n'
        '/* ' + MARK + ' */\n'
        'const mediaPathGuard_1 = require("../../helpers/mediaPathGuard");', 1)

    # read route
    read_call = 'const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(`${uuid}/${type}/${file_name}`, "GET");'
    once(ctext, read_call, "getMediaFile call")
    ctext = ctext.replace(read_call,
        '/* ' + MARK + ' */\n'
        '                const __mg = mediaPathGuard_1.validateMedia({ kind: "read", uuid: uuid, type: type, file_name: file_name, companyUuid: callerCompanyUuid });\n'
        '                if (!__mg.ok) {\n'
        '                    return response.status(__mg.status).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: __mg.message, service: "MEDIA" } }));\n'
        '                }\n'
        '                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(__mg.path, "GET");', 1)

    # direct route
    direct_call = 'const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(`direct/${uuid}/${type}/${file_name}`, "GET");'
    once(ctext, direct_call, "getDirectMediaFile call")
    ctext = ctext.replace(direct_call,
        '/* ' + MARK + ' */\n'
        '                const __mg = mediaPathGuard_1.validateMedia({ kind: "direct", uuid: uuid, type: type, file_name: file_name });\n'
        '                if (!__mg.ok) {\n'
        '                    return response.status(__mg.status).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: __mg.message, service: "MEDIA" } }));\n'
        '                }\n'
        '                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(__mg.path, "GET");', 1)

    # default route
    default_call = 'const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(`default/${type}/${file_name}`, "GET");'
    once(ctext, default_call, "getDefaultMediaFile call")
    ctext = ctext.replace(default_call,
        '/* ' + MARK + ': stock route - a real user session (not guest/aiBot), the\n'
        '                   recording type only, a strict file name. */\n'
        '                if (!(request && request.auth && request.auth.uuid) || ["guest", "aiBot"].indexOf(String((request.auth && request.auth.type) || "")) !== -1) {\n'
        '                    return response.status(401).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: "A signed-in account is required.", service: "MEDIA" } }));\n'
        '                }\n'
        '                const __mg = mediaPathGuard_1.validateMedia({ kind: "default", type: type, file_name: file_name });\n'
        '                if (!__mg.ok) {\n'
        '                    return response.status(__mg.status).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: __mg.message, service: "MEDIA" } }));\n'
        '                }\n'
        '                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(__mg.path, "GET");', 1)

    # upload-url (shared by /upload/url and /direct/upload/url) - defence in depth
    upload_call = 'const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("upload/url", "POST", requestData);'
    once(ctext, upload_call, "getUploadSignedUrl call")
    ctext = ctext.replace(upload_call,
        '/* ' + MARK + ' */\n'
        '                const __mg = mediaPathGuard_1.validateMedia({ kind: "upload", uuid: requestData && requestData.uuid, type: requestData && requestData.type, file_name: requestData && requestData.file_name });\n'
        '                if (!__mg.ok) {\n'
        '                    return response.status(__mg.status).send(new ResponseModel_1.ResponseModel({ success: false, error: { message: __mg.message, service: "MEDIA" } }));\n'
        '                }\n'
        '                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("upload/url", "POST", requestData);', 1)

    # delete - defence in depth
    delete_call = 'const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("delete", "DELETE", requestData);'
    once(ctext, delete_call, "deleteFile call")
    ctext = ctext.replace(delete_call,
        '/* ' + MARK + ' */\n'
        '                const __mg = mediaPathGuard_1.validateMedia({ kind: "delete", uuid: pathUuid, type: type, file_name: fileName });\n'
        '                if (!__mg.ok) {\n'
        '                    return refuse(__mg.status, __mg.message);\n'
        '                }\n'
        '                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("delete", "DELETE", requestData);', 1)

    # ---- mediaRoute.js ----
    once(rtext, 'const AuditTrail_1 = require("../middlewares/AuditTrail");', "mediaRoute requires")
    rtext = rtext.replace(
        'const AuditTrail_1 = require("../middlewares/AuditTrail");',
        'const AuditTrail_1 = require("../middlewares/AuditTrail");\n'
        '/* ' + MARK + ' */\n'
        'const mediaPathGuard_1 = require("../helpers/mediaPathGuard");', 1)

    guard_anchor = ('    if (DIRECT_PUBLIC_TYPES.has(type)) {\n'
                    '        return next();\n'
                    '    }')
    once(rtext, guard_anchor, "directTypeGuard public branch")
    rtext = rtext.replace(guard_anchor,
        '    if (DIRECT_PUBLIC_TYPES.has(type)) {\n'
        '        /* ' + MARK + ': a public fax/video link must still be a plain file\n'
        '           name - never a path, an encoded char or a dot-segment. */\n'
        '        if (!mediaPathGuard_1.isValidMediaName(String((_b2 = (_a2 = request === null || request === void 0 ? void 0 : request.params) === null || _a2 === void 0 ? void 0 : _a2.file_name) !== null && _b2 !== void 0 ? _b2 : ""))) {\n'
        '            return response.status(400).json({ success: false, error: { message: "That file name is not allowed.", service: "MEDIA" } });\n'
        '        }\n'
        '        return next();\n'
        '    }', 1)
    # the directTypeGuard destructures var _a, _b, _c; add _a2,_b2 for the line above
    once(rtext, 'const directTypeGuard = (request, response, next) => {\n    var _a, _b, _c;',
         "directTypeGuard var decl")
    rtext = rtext.replace(
        'const directTypeGuard = (request, response, next) => {\n    var _a, _b, _c;',
        'const directTypeGuard = (request, response, next) => {\n    var _a, _b, _c, _a2, _b2;', 1)

    open(ctrl, "w", encoding="utf-8").write(ctext)
    open(rout, "w", encoding="utf-8").write(rtext)
    print("patch_dist: MediaController.js and mediaRoute.js patched; helpers/mediaPathGuard.js installed.")

main()
