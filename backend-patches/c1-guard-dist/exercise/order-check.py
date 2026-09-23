#!/usr/bin/env python3
"""Assert that one marker appears before another in a file. Test use only.

    order-check.py <file> <must-come-first> <must-come-second>

Exit 0 when the order holds, 1 when it does not, 2 when either marker is
absent - so a missing marker can never read as a pass.
"""

import sys

path, first, second = sys.argv[1], sys.argv[2], sys.argv[3]
text = open(path, encoding="utf8").read()
if first not in text or second not in text:
    print("order-check.py: %r present=%s, %r present=%s"
          % (first, first in text, second, second in text))
    raise SystemExit(2)
if text.index(first) < text.index(second):
    print("%s comes before %s" % (first, second))
    raise SystemExit(0)
print("WRONG ORDER: %s comes after %s" % (first, second))
raise SystemExit(1)
