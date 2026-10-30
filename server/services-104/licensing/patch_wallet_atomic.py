#!/usr/bin/env python3
"""OPTIONAL: makes the existing wallet writers atomic (MCM_WALLET_ATOMIC_V1).

    patch_wallet_atomic.py <dist dir> --check
    patch_wallet_atomic.py <dist dir>

NOT part of the default licensing install. apply-licensing.sh runs it only with
--also-wallet-atomic, and it changes existing payment code, so it needs the
owner's yes on its own.

Why: companies.amount is the wallet. Licensing moves it atomically
(UPDATE ... amount = amount - x WHERE amount >= x). Three existing writers do
not, so a licensing debit (or any usage charge) made between their read and
their write is lost:

  1. controllers/Stripe/PaymentController.js, Add Fund webhook
       company.amount = updatedWalletAmount; yield company.save();
     sets an ABSOLUTE balance computed when the payment intent was CREATED
     (balance then + top-up). Anything spent since is erased: the customer keeps
     the money. Now: company.increment({ amount: <top-up> }) - the top-up is
     added to whatever the balance is now. The webhook already drops a repeated
     Stripe event (PaymentWebhook event_id, "duplicate: true"), so an increment
     cannot be applied twice for one event.
  2. same file, auto_recharge webhook
       const totalAmount = company.amount + amount; company.update({ amount: totalAmount })
     on an instance read earlier. Now: increment, then reload.
  3. controllers/DID/DidwwController.js (1x), DidwwControllerOwn.js (2x)
       read amount, then update({ amount: read + addCost })     (addCost is 0.0)
     a read-then-write that can only erase concurrent changes. Now:
       Company.increment({ amount: addCost }, { where })   - a no-op that erases nothing.

Same rules as patch_dist.py: exact anchors, all worked out before any write,
one backup per file, marker = no second change. Backups are named
<file>.bak-licensing-<PATCH_STAMP>, the same as patch_dist.py's, so one apply
window = one stamp = one rollback.sh restore.

    patch_wallet_atomic.py <dist dir> --check --diff   also print each change as a diff
"""
import difflib
import os
import re
import shutil
import sys
import time

MARKER = "MCM_WALLET_ATOMIC_V1"
STAMP = os.environ.get("PATCH_STAMP") or time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())


class Stop(Exception):
    pass


ADD_FUND_AT = """                                    company.amount = updatedWalletAmount;
                                    yield company.save();
"""
ADD_FUND = """                                    /*MCM_WALLET_ATOMIC_V1 add the top-up to the balance as it is NOW; setting the
                                      balance computed at intent time erased anything spent since. */
                                    yield company.increment({ amount: Number(amount) || 0 });
                                    yield company.reload();
"""
AUTO_AT = """                                    const totalAmount = (Number(company.amount) + Number(amount));
                                    yield company.update({ amount: totalAmount });
"""
AUTO = """                                    /*MCM_WALLET_ATOMIC_V1 atomic add, not read-then-write. */
                                    yield company.increment({ amount: Number(amount) || 0 });
                                    yield company.reload();
                                    const totalAmount = Number(company.amount);
"""
DIDWW_RE = re.compile(
    r"yield Company_1\.default\.update\(\{ amount: \(\((_[a-z0-9]+) = companyAmount === null \|\| companyAmount === void 0 \? void 0 : companyAmount\.amount\) !== null && \1 !== void 0 \? \1 : 0\) \+ addCost \}, \{ where: \{ uuid: company_uuid \} \}\);"
)
DIDWW = "/*MCM_WALLET_ATOMIC_V1*/ yield Company_1.default.increment({ amount: addCost }, { where: { uuid: company_uuid } });"

FILES = {
    "controllers/Stripe/PaymentController.js": ("text", [(ADD_FUND_AT, ADD_FUND, "add_fund absolute set"), (AUTO_AT, AUTO, "auto_recharge read-then-write")]),
    "controllers/DID/DidwwController.js": ("regex", 1),
    "controllers/DID/DidwwControllerOwn.js": ("regex", 2),
}


def plan(dist):
    writes = []
    for rel, (kind, spec) in FILES.items():
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            raise Stop("missing %s" % rel)
        src = open(path, encoding="utf-8").read()
        if MARKER in src:
            continue
        if kind == "text":
            out = src
            for anchor, repl, label in spec:
                if out.count(anchor) != 1:
                    raise Stop("anchor '%s' found %d times in %s, wanted exactly 1" % (label, out.count(anchor), rel))
                out = out.replace(anchor, repl)
        else:
            n = len(DIDWW_RE.findall(src))
            if n != spec:
                raise Stop("Didww read-then-write found %d times in %s, wanted %d" % (n, rel, spec))
            out = DIDWW_RE.sub(DIDWW, src)
        writes.append((path, out))
    return writes


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    if len(args) != 1:
        print(__doc__)
        return 2
    dist = os.path.abspath(args[0])
    try:
        writes = plan(dist)
    except Stop as e:
        print("STOPPING: %s. Nothing was written." % e, file=sys.stderr)
        return 3
    if not writes:
        print("   nothing to do - %s already carries %s" % (dist, MARKER))
        return 0
    for path, text in writes:
        rel = os.path.relpath(path, dist)
        print("   %s %s (atomic wallet write)" % ("would patch" if check else "patch", rel))
        if "--diff" in sys.argv:
            old = open(path, encoding="utf-8").read().splitlines()
            for line in difflib.unified_diff(old, text.splitlines(), "live/" + rel, "patched/" + rel, n=1, lineterm=""):
                print("      | " + line[:220])
    if check:
        return 0
    for path, text in writes:
        shutil.copy2(path, "%s.bak-licensing-%s" % (path, STAMP))
        tmp = path + ".tmp-walletatomic"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
