#!/usr/bin/env python3
"""Cut out the live logout privilege gate so it can be compared byte for byte.

    gate-slice.py <AuthController.js> <out.txt>

Test use only. It fails loudly if the gate is not there, so a comparison can
never pass by having compared two empty files.
"""

import sys

START = "/*MCM_LOGOUT_PRIVILEGE_GATE_V1*/"
END = "const normalizedUserUuid"

text = open(sys.argv[1], encoding="utf8").read()
if START not in text:
    raise SystemExit("gate-slice.py: the live gate is not in %s" % sys.argv[1])
start = text.index(START)
end = text.index(END, start)
slice_ = text[start:end]
if len(slice_) < 200:
    raise SystemExit("gate-slice.py: the slice is only %d bytes, which is not the gate" % len(slice_))
open(sys.argv[2], "w", encoding="utf8").write(slice_)
print("sliced %d bytes" % len(slice_))
