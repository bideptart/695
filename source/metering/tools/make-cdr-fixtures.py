#!/usr/bin/env python3
"""Build synthetic .cdr.xml leg pairs from a sanitised real sample.

The shape has to be real or the benchmark measures the wrong thing: the
ingester's work is parsing a FreeSWITCH CDR, correlating two legs and fitting
the result to the tenant's column widths, and a hand-written toy file exercises
none of that. So a real file is taken read-only from
/opt/call-recordings/cdr/processed on 181, and then SANITISED before it is ever
written to disk here.

Sanitising, in one place so it can be checked:
  * every run of 7 or more digits is replaced with a number in the reserved
    555-01xx range, which cannot be dialled
  * every uuid is replaced with a generated one
  * the tenant's own domain and company uuid are replaced

Usage:
    tools/make-cdr-fixtures.py <sanitised-sample.xml> <out-dir> <pairs> \
        <company-uuid> <domain>
"""
import os
import re
import sys
import uuid as uuidlib

DIGITS = re.compile(r"\d{7,}")
UUID_RE = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")


def sanitise(text, counter=[0]):
    """No real phone number and no real uuid survives this."""
    def fake_number(_match):
        counter[0] += 1
        return f"1555010{counter[0] % 10000:04d}"
    text = DIGITS.sub(fake_number, text)
    return UUID_RE.sub(lambda _m: str(uuidlib.uuid4()), text)


def set_field(text, name, value):
    """Replace a field, or add it to <variables> if the sample has no such tag.

    Real CDRs vary in which variables FreeSWITCH wrote, and the particular leg
    this sample came from carries no company_uuid at all - which is why the
    ingester would route it nowhere. The benchmark needs a routable call, so the
    field is added rather than skipped."""
    if re.search(rf"<{name}>.*?</{name}>", text, re.S):
        return re.sub(rf"<{name}>.*?</{name}>", f"<{name}>{value}</{name}>", text, flags=re.S)
    if "<variables>" in text:
        return text.replace("<variables>", f"<variables>\n    <{name}>{value}</{name}>", 1)
    return text


def main():
    sample_path, out_dir, pairs, company, domain = sys.argv[1:6]
    pairs = int(pairs)
    raw = open(sample_path).read()
    os.makedirs(out_dir, exist_ok=True)

    written = 0
    for n in range(pairs):
        bond = str(uuidlib.uuid4())
        user_uuid = str(uuidlib.uuid4())
        carrier_uuid = str(uuidlib.uuid4())
        destination = f"1555010{n % 10000:04d}"
        for own, partner, host, role in ((user_uuid, carrier_uuid, "127.0.0.1", "user"),
                                         (carrier_uuid, user_uuid, "38.147.130.91", "carrier")):
            body = sanitise(raw)
            body = set_field(body, "uuid", own)
            body = set_field(body, "signal_bond", partner)
            body = set_field(body, "sip_from_host", host)
            body = set_field(body, "sip_to_host", host if role == "carrier" else domain)
            body = set_field(body, "destination_number", destination)
            body = set_field(body, "company_uuid", company)
            body = set_field(body, "accountcode", company)
            body = set_field(body, "sip_h_X-Domain", domain)
            body = set_field(body, "billsec", str(30 + (n % 120)))
            body = set_field(body, "direction", "outbound")
            with open(os.path.join(out_dir, f"{own}.cdr.xml"), "w") as fh:
                fh.write(body)
            written += 1
    print(f"wrote {written} leg files ({pairs} pairs) to {out_dir}")


if __name__ == "__main__":
    main()
