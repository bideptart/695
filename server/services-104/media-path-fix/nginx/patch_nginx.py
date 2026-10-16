#!/usr/bin/env python3
"""Insert the MCM_MEDIA_PATH_FIX_V1 include into the 695api server block.

usage: patch_nginx.py <path to 695-api.conf> <absolute path of the snippet as nginx will read it>

Refuses (exit 1) when the anchor is missing / not unique / not inside the
695api.mycountrymobile.com server block, or when the file is already patched.
Touches nothing else: one comment line and one include line are added right
after the anchor line.
"""
import sys, re

MARK = "MCM_MEDIA_PATH_FIX_V1"
ANCHOR = "    real_ip_header CF-Connecting-IP;\n"
SERVER_NAME = "    server_name 695api.mycountrymobile.com;\n"

def die(msg):
    sys.stderr.write("patch_nginx: REFUSED - %s\n" % msg)
    sys.exit(1)

def main():
    if len(sys.argv) != 3:
        die("usage: patch_nginx.py <695-api.conf> <snippet path>")
    conf, snippet = sys.argv[1], sys.argv[2]
    text = open(conf, encoding="utf-8").read()
    if MARK in text:
        die("already patched (%s present)" % MARK)
    if text.count(ANCHOR) != 1:
        die("anchor 'real_ip_header CF-Connecting-IP;' found %d times, need exactly 1" % text.count(ANCHOR))
    if text.count(SERVER_NAME) != 1:
        die("695api server_name line found %d times, need exactly 1" % text.count(SERVER_NAME))
    a = text.index(ANCHOR)
    s = text.index(SERVER_NAME)
    # the server block that holds server_name 695api... : from its "server {" to the next "server {"
    block_start = text.rfind("server {", 0, s)
    nxt = text.find("\nserver {", s)
    block_end = nxt if nxt != -1 else len(text)
    if not (block_start < a < block_end):
        die("anchor is not inside the 695api server block")
    if re.search(r"^\s*location\b", text[block_start:a], re.M):
        die("anchor is no longer before the first location of the 695api block")
    insert = ("    # %s interim: refuse encoded / dot-dot / backslash paths on /api/media/ (400).\n"
              "    include %s;\n") % (MARK, snippet)
    pos = a + len(ANCHOR)
    out = text[:pos] + insert + text[pos:]
    open(conf, "w", encoding="utf-8").write(out)
    print("patch_nginx: include added to the 695api server block of %s" % conf)

main()
