#!/usr/bin/env python3
"""Binds four PaymentController route handlers to their controller.

    patch_dist.py <dist>                    patch (idempotent: a patched tree is left alone)
    patch_dist.py <dist> --check            say what it would do, change nothing
    patch_dist.py <dist> --restore <stamp>  put back the original kept by a run with PATCH_STAMP=<stamp>

WHAT WAS WRONG. routers/paymentRoute.js hands Express the bare methods
(`Main.charge`, `Main.addFundV2`, `Main.upgradeTrialPlan`, `Main.renewPlanPayment`).
A class method passed that way loses its object: inside it `this` is undefined
(class bodies are strict mode). The four only use `this` on their failure path,
to call `this.ingestPaymentFailureAlert(...)`, so a payment that FAILS throws
"Cannot read properties of undefined (reading 'ingestPaymentFailureAlert')".
That replaces the real reason (Stripe's message) in the answer, and the
payment-failure alert is never raised. Successful payments are unaffected.

THE FIX is the one the same constructor already uses for paymentStatusWebhook
and handleExtraStorageRenewWebhookSuccess: bind the four in the constructor, so
each instance carries a bound copy. Nothing else in the file changes.

Exit codes: 0 done / nothing to do, 4 the file is not what this was cut for,
6 restore refused (the file changed after this patch wrote it).
"""
import hashlib
import os
import sys

TAG = "paybind"
MARKER = "/*MCM_PAYMENT_BIND_V1*/"
REL = "controllers/Stripe/PaymentController.js"
ANCHOR = """        this.paymentStatusWebhook = this.paymentStatusWebhook.bind(this);
        this.handleExtraStorageRenewWebhookSuccess = this.handleExtraStorageRenewWebhookSuccess.bind(this);
    }
"""
REPLACEMENT = """        this.paymentStatusWebhook = this.paymentStatusWebhook.bind(this);
        this.handleExtraStorageRenewWebhookSuccess = this.handleExtraStorageRenewWebhookSuccess.bind(this);
        """ + MARKER + """
        /* The routes hand Express these methods bare (Main.charge, ...), so
           without a bound copy `this` is undefined inside them and a FAILED
           payment throws on this.ingestPaymentFailureAlert, hiding Stripe's
           reason and dropping the failure alert. */
        this.charge = this.charge.bind(this);
        this.addFundV2 = this.addFundV2.bind(this);
        this.upgradeTrialPlan = this.upgradeTrialPlan.bind(this);
        this.renewPlanPayment = this.renewPlanPayment.bind(this);
    }
"""


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def stop(code, msg):
    print("STOPPING: " + msg, file=sys.stderr)
    sys.exit(code)


def main():
    if len(sys.argv) < 2:
        stop(2, "usage: patch_dist.py <dist> [--check | --restore <stamp>]")
    dist = sys.argv[1]
    path = os.path.join(dist, REL)
    if not os.path.isfile(path):
        stop(4, "%s not found" % path)
    with open(path, encoding="utf-8") as f:
        src = f.read()

    if len(sys.argv) >= 3 and sys.argv[2] == "--restore":
        stamp = sys.argv[3] if len(sys.argv) > 3 else stop(2, "--restore needs a stamp")
        bak, summ = "%s.bak-%s-%s" % (path, TAG, stamp), "%s.sum-%s-%s" % (path, TAG, stamp)
        if not (os.path.isfile(bak) and os.path.isfile(summ)):
            stop(6, "no original kept under stamp %s" % stamp)
        if sha(src) != open(summ).read().strip():
            stop(6, "%s changed after this patch wrote it; putting the original back would undo that change too" % REL)
        tmp = path + ".tmp-" + TAG
        with open(bak, encoding="utf-8") as f, open(tmp, "w", encoding="utf-8") as g:
            g.write(f.read())
        os.replace(tmp, path)
        print("restored %s" % REL)
        return

    check = len(sys.argv) >= 3 and sys.argv[2] == "--check"
    if MARKER in src:
        print("%s: already patched" % REL)
        return
    if src.count(ANCHOR) != 1:
        stop(4, "%s: the constructor is not the one this patch was cut for (anchor found %d times)" % (REL, src.count(ANCHOR)))
    for name in ("charge", "addFundV2", "upgradeTrialPlan", "renewPlanPayment", "ingestPaymentFailureAlert"):
        if ("    %s(" % name) not in src:
            stop(4, "%s: method %s not found" % (REL, name))
    if check:
        print("%s: would patch" % REL)
        return

    out = src.replace(ANCHOR, REPLACEMENT)
    stamp = os.environ.get("PATCH_STAMP")
    if stamp:
        with open("%s.bak-%s-%s" % (path, TAG, stamp), "w", encoding="utf-8") as f:
            f.write(src)
        with open("%s.sum-%s-%s" % (path, TAG, stamp), "w") as f:
            f.write(sha(out))
    tmp = path + ".tmp-" + TAG
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(out)
    os.replace(tmp, path)
    print("patched %s" % REL)


if __name__ == "__main__":
    main()
