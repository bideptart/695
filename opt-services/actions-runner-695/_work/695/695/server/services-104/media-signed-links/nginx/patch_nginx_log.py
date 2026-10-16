#!/usr/bin/env python3
"""Make the 695api server block log with the masked format (MCM_MEDIA_SIGNED_LINKS_V1).

usage: patch_nginx_log.py <path to 695-api.conf>

One comment line and one `access_log /var/log/nginx/access.log mcm_masked;`
line go right after `server_name 695api.mycountrymobile.com;` - same file as
today, same "combined" layout, signature masked. The format and the maps live
in /etc/nginx/conf.d/695-media-link-log.conf. Refuses when the anchor is not
exactly once, the block already has its own access_log, or the file is
already patched. Independent of MCM_MEDIA_PATH_FIX_V1's include (different anchor).
"""
import re
import sys

MARK = "MCM_MEDIA_SIGNED_LINKS_V1"
ANCHOR = "    server_name 695api.mycountrymobile.com;\n"


def die(msg):
    sys.stderr.write("patch_nginx_log: REFUSED - %s\n" % msg)
    sys.exit(1)


def main():
    if len(sys.argv) != 2:
        die("usage: patch_nginx_log.py <695-api.conf>")
    conf = sys.argv[1]
    text = open(conf, encoding="utf-8").read()
    if MARK in text:
        die("already patched (%s present)" % MARK)
    if text.count(ANCHOR) != 1:
        die("695api server_name line found %d times, need exactly 1" % text.count(ANCHOR))
    s = text.index(ANCHOR)
    start = text.rfind("server {", 0, s)
    nxt = text.find("\nserver {", s)
    block = text[start:(nxt if nxt != -1 else len(text))]
    if re.search(r"^\s*access_log\b", block, re.M):
        die("the 695api block already has an access_log line - not touching it")
    pos = s + len(ANCHOR)
    insert = ("    # %s: same file and layout as before, a media link's sig masked.\n"
              "    access_log /var/log/nginx/access.log mcm_masked;\n") % MARK
    open(conf, "w", encoding="utf-8").write(text[:pos] + insert + text[pos:])
    print("patch_nginx_log: access_log with the masked format added to the 695api block of %s" % conf)


main()
