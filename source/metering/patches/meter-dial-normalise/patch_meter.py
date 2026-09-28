#!/usr/bin/env python3
"""Make usage-meter.py price outbound calls on the digits the carrier is sent (M1/M4, 24 Sep).

Usage: patch_meter.py <in usage-meter.py> <out usage-meter.py>
Anchored and idempotent: refuses if an anchor is missing, returns the input
unchanged if it is already patched. Used for the live file (sha bd151f57) and
for the repository's newer meter, so both carry the same code.
"""
import sys

MARK = "# --- copied verbatim from dialplan-router router/admission.py @ d51467d"
GATE = 'GATE_MIN_E164_DIGITS = 7  # Niue +683 xxxx and Tokelau +690 xxxx are the shortest real numbers\n\n\ndef gate_dial_digits(dest):\n    """(leading +, ASCII digits, clean) of what the carrier is sent. Clean = only digits, one leading +, and\n    separator junk (spaces, punctuation, symbols, invisible marks); a letter or a later + means not a dial string."""\n    s = unicodedata.normalize("NFKC", str(dest or ""))\n    plus, out, clean = False, [], True\n    for ch in s:\n        if ch == "+":\n            if out or plus:\n                clean = False  # "77701🇺🇸+1213…": a + after digits is not one number\n            plus = True\n        elif ch.isdecimal():\n            out.append(str(unicodedata.decimal(ch)))\n        elif unicodedata.category(ch)[0] in ("L", "M"):\n            clean = False  # letters: a routing token or a uuid, never something a carrier dials\n    return plus, "".join(out), clean\n\n\ndef gate_number(dest):\n    """The number the gate prices: the meter\'s reading of the carrier-bound digits, stricter where they are unambiguous.\n\n    00/011 reach the carrier as typed, so they always mean abroad; a typed + means E.164 from 7 digits up.\n    + with exactly 10 digits stays NANP (the carrier gets the same digits as a bare 10-digit dial).\n    Anything that is not a clean dial string keeps the meter\'s own reading of the raw text.\n    """\n    plus, d, clean = gate_dial_digits(dest)\n    if not clean:\n        return meter_normalise(dest)\n    if not d:\n        return None\n    for prefix in ("011", "00"):\n        if d.startswith(prefix) and len(d) - len(prefix) >= GATE_MIN_E164_DIGITS:\n            return d[len(prefix):]\n    if plus and GATE_MIN_E164_DIGITS <= len(d) <= 9:\n        return d\n    return meter_normalise(("+" if plus else "") + d)\n'
INSERT = (
    "\n\nmeter_normalise = normalise  # the router's name for this function\n\n\n"
    + MARK + " (tests/test_dial_parity.py keeps them equal)\n"
    + GATE
    + "# --- end of copy\n\n\n"
    "def carrier_number(dest):\n"
    "    \"\"\"Outbound only: the number the carrier is sent, read exactly as the router's credit gate reads it.\"\"\"\n"
    "    return gate_number(dest)\n"
)


def patch(text):
    if MARK in text:
        return text
    edits = [
        ("import re\n", "import re\nimport unicodedata\n", 1),
        ("    if len(d) == 10:                              # a bare NANP number\n        d = \"1\" + d\n    return d\n",
         None, 1),
        ("    digits = normalise(row.get(\"destination_number\"))\n    billsec = _int(row.get(\"billsec\"))",
         "    digits = carrier_number(row.get(\"destination_number\"))\n    billsec = _int(row.get(\"billsec\"))", 1),
        ("            digits = normalise(r.get(\"destination_number\"))\n            rec[\"rating_evidence\"]",
         "            digits = carrier_number(r.get(\"destination_number\"))\n            rec[\"rating_evidence\"]", 1),
    ]
    for old, new, count in edits:
        if text.count(old) != count:
            raise SystemExit(f"anchor not found exactly {count}x: {old[:60]!r}")
        text = text.replace(old, old + INSERT if new is None else new)
    return text


if __name__ == "__main__":
    import os
    src, dst = sys.argv[1], sys.argv[2]
    with open(src) as fh:
        text = patch(fh.read())
    with open(dst + ".tmp", "w") as fh:
        fh.write(text)
    os.replace(dst + ".tmp", dst)
