#!/usr/bin/env python3
"""Make a deliberately altered copy for the foreign-tree test. Test use only.

    alter.py <file> <find> <replace>

It fails loudly when <find> is not there, so a foreign-tree test can never
pass by having altered nothing.
"""

import sys

path, find, repl = sys.argv[1], sys.argv[2], sys.argv[3]
text = open(path, encoding="utf8").read()
if find not in text:
    raise SystemExit("alter.py: %r is not in %s, so nothing was altered" % (find[:60], path))
open(path, "w", encoding="utf8").write(text.replace(find, repl, 1))
print("altered %s: %r -> %r" % (path, find[:40], repl[:40]))
