#!/usr/bin/env python3
"""Patch video-api dist (webpack bundle) with MCM_MEDIA_SIGNED_LINKS_V1.

usage: patch_video_api.py <dist dir>

MeetingRepository builds the recording link at two places (the meeting list
and the meeting detail); both now sign it (2 h). The size probe (HEAD) that
follows uses the same signed link. The request logger (which wrote answers
raw) now masks a link's sig before writing.
"""
import os, shutil, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "lib"))
import wpmod  # noqa: E402

MARK = "MCM_MEDIA_SIGNED_LINKS_V1"
LIB = os.path.join(os.path.dirname(HERE), "lib", "mediaLinkToken.js")
SIGN = "require(\"./mediaLinkToken.js\").signDirectUrl("


def die(msg):
    sys.stderr.write("patch_video_api: REFUSED - %s\n" % msg)
    sys.exit(1)


def main():
    if len(sys.argv) != 2:
        die("usage: patch_video_api.py <dist dir>")
    bundle = os.path.join(sys.argv[1], "src", "index.js")
    helper = os.path.join(sys.argv[1], "src", "mediaLinkToken.js")
    if not os.path.isfile(bundle):
        die("missing %s" % bundle)
    t = open(bundle, encoding="utf-8").read()
    if MARK in t or os.path.exists(helper):
        die("already patched")
    list_url = ("? `${secret_1.default.MAIN_API_URL}${urlExtension}/media/direct/${(recording === null || recording === void 0 ? void 0 : recording.companyId) || "
                "(meeting === null || meeting === void 0 ? void 0 : meeting.companyId)}/video_recording/${recording.name}`\n")
    detail_url = "const fileUrl = `${secret_1.default.MAIN_API_URL}${urlExtension}/media/direct/${recording.companyId}/video_recording/${recording.name}`;\n"
    try:
        t = wpmod.edit(t, "./src/repositories/MeetingRepository.ts", [
            (list_url, "? /* " + MARK + " */ " + SIGN + list_url[2:-1] + ", { ttlSeconds: 7200 })\n"),
            (detail_url, "/* " + MARK + " */ const fileUrl = " + SIGN + detail_url[len("const fileUrl = "):-2] + ", { ttlSeconds: 7200 });\n"),
        ])
        # video-api's request log had no redaction at all: the signed links in its
        # answers would be written whole. Every line now goes through redactLinks.
        log_anchor = "const appendLogAsync = (logFilePath, log) => {\n    fs_1.default.appendFile(logFilePath, log, (error) => {\n"
        t = wpmod.edit(t, "./src/middleware/Logger.ts", [(
            log_anchor,
            "/* " + MARK + ": a link's signature never reaches this file. */\n"
            "const appendLogAsync = (logFilePath, log) => {\n    fs_1.default.appendFile(logFilePath, require(\"./mediaLinkToken.js\").redactLinks(String(log)), (error) => {\n",
        )])
    except wpmod.Refused as e:
        die(str(e))
    shutil.copyfile(LIB, helper)
    with open(bundle, "w", encoding="utf-8") as f:
        f.write(t)
    print("patch_video_api: MeetingRepository (2 links) + Logger patched; mediaLinkToken.js installed.")


main()
