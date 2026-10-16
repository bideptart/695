#!/usr/bin/env python3
"""Patch sms-api dist (webpack bundle) with MCM_MEDIA_SIGNED_LINKS_V1.

usage: patch_sms_api.py <dist dir>     (dist/src/index.js is edited, dist/src/mediaLinkToken.js installed)

  FaxRepository.sendFax   the document URL handed to the carrier is signed (24 h)
  FaxController.run       every fax answer re-signs our own fax document links
                          (mediaUrl / storedMediaUrl / ...), fresh on each read,
                          so the portal's "open the PDF" link works after the
                          grace release and a stored link never outlives a day.
The stored rows keep the unsigned canonical address; nothing in the database
changes.
"""
import os, shutil, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "lib"))
import wpmod  # noqa: E402

MARK = "MCM_MEDIA_SIGNED_LINKS_V1"
LIB = os.path.join(os.path.dirname(HERE), "lib", "mediaLinkToken.js")


def die(msg):
    sys.stderr.write("patch_sms_api: REFUSED - %s\n" % msg)
    sys.exit(1)


def main():
    if len(sys.argv) != 2:
        die("usage: patch_sms_api.py <dist dir>")
    bundle = os.path.join(sys.argv[1], "src", "index.js")
    helper = os.path.join(sys.argv[1], "src", "mediaLinkToken.js")
    if not os.path.isfile(bundle):
        die("missing %s" % bundle)
    t = open(bundle, encoding="utf-8").read()
    if MARK in t or os.path.exists(helper):
        die("already patched")
    try:
        t = wpmod.edit(t, "./src/repositories/FaxRepository.ts", [(
            "                mediaUrl: String(body.mediaUrl).trim(),\n                storePreview: previewAsked,\n",
            "                /* " + MARK + ": the carrier fetches a signed link (24 h). */\n"
            "                mediaUrl: require(\"./mediaLinkToken.js\").signDirectUrl(String(body.mediaUrl).trim(), { ttlSeconds: 86400 }),\n"
            "                storePreview: previewAsked,\n",
        )])
        t = wpmod.edit(t, "./src/controllers/FaxController.ts", [(
            "                const result = await work(request.body, request.user, request);\n",
            "                /* " + MARK + ": our fax document links leave signed and fresh. */\n"
            "                const result = require(\"./mediaLinkToken.js\").signFaxLinksDeep(await work(request.body, request.user, request), { ttlSeconds: 86400 });\n",
        )])
    except wpmod.Refused as e:
        die(str(e))
    shutil.copyfile(LIB, helper)
    with open(bundle, "w", encoding="utf-8") as f:
        f.write(t)
    print("patch_sms_api: FaxRepository + FaxController patched; mediaLinkToken.js installed.")


main()
