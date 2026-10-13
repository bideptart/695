#!/usr/bin/env python3
"""Charges the customer the new card was saved to, not an empty one.

    patch_dist.py <dist>                    patch (idempotent)
    patch_dist.py <dist> --check            say what it would do, change nothing
    patch_dist.py <dist> --restore <stamp>  put back the originals kept by a run with PATCH_STAMP=<stamp>

WHAT WAS WRONG. Two purchase paths read the company's Stripe customer
(companies.stripe_token) BEFORE saving a new card, then charge with that value:

  controllers/CompanyAddonController.js   buy            (Billing > Add-ons)
  controllers/UserController.js           buyCompanyLicense (licences)

CommonHelper.saveCard creates the customer when the company has none and
returns it as `customer_id` - but these two never read it back. A company with
no customer yet (every new company, and every company after a move to another
Stripe account) is charged with customer "" and Stripe refuses:
"You passed an empty string for 'customer'". They also ignored a failed
saveCard and went on to charge. Every other caller (fax, DID orders, members)
already uses saveCard's customer_id.

THE FIX: keep saveCard's answer; stop with its message when it failed; charge
the customer it returns. Nothing else changes.

Exit codes: 0 done / nothing to do, 4 a file is not what this was cut for,
6 restore refused (a file changed after this patch wrote it).
"""
import hashlib
import os
import sys

TAG = "paycust"
MARKER = "/*MCM_PAYMENT_CUSTOMER_V1*/"

ADDON_REL = "controllers/CompanyAddonController.js"
ADDON_EDITS = [
    ("""            const customer_id = company.stripe_token;
""", """            """ + MARKER + """ /* let: replaced below by the customer saveCard returns */
            let customer_id = company.stripe_token;
"""),
    ("""                if (!payment_method)
                    return (0, responseHelper_1.sendError)(res, "A payment method is required.");
                yield CommonHelper_1.default.saveCard({ company_uuid, uuid }, payment_method, true);
""", """                if (!payment_method)
                    return (0, responseHelper_1.sendError)(res, "A payment method is required.");
                """ + MARKER + """
                /* saveCard creates the company's Stripe customer when there is
                   none and returns it; charging the value read before it was
                   made sends customer "" and Stripe refuses the payment. */
                const savedCard = yield CommonHelper_1.default.saveCard({ company_uuid, uuid }, payment_method, true);
                if (!(savedCard === null || savedCard === void 0 ? void 0 : savedCard.success))
                    return (0, responseHelper_1.sendError)(res, (savedCard === null || savedCard === void 0 ? void 0 : savedCard.message) || "The card could not be saved.");
                customer_id = savedCard.customer_id || customer_id;
"""),
]

USER_REL = "controllers/UserController.js"
USER_EDITS = [
    ("""                    payment_method = payment === null || payment === void 0 ? void 0 : payment.payment_method_id;
                    yield CommonHelper_1.default.saveCard({
                        company_uuid,
                        uuid,
                    }, payment.payment_method_id, true);
""", """                    payment_method = payment === null || payment === void 0 ? void 0 : payment.payment_method_id;
                    """ + MARKER + """
                    /* saveCard creates the company's Stripe customer when there
                       is none and returns it; customer_id was read before that. */
                    const savedCard = yield CommonHelper_1.default.saveCard({
                        company_uuid,
                        uuid,
                    }, payment.payment_method_id, true);
                    if (!(savedCard === null || savedCard === void 0 ? void 0 : savedCard.success)) {
                        return _super.sendError.call(this, res, (savedCard === null || savedCard === void 0 ? void 0 : savedCard.message) || "The card could not be saved.");
                    }
                    customer_id = savedCard.customer_id || customer_id;
"""),
]

FILES = [(ADDON_REL, ADDON_EDITS), (USER_REL, USER_EDITS)]


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def stop(code, msg):
    print("STOPPING: " + msg, file=sys.stderr)
    sys.exit(code)


def write(path, text):
    tmp = path + ".tmp-" + TAG
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)


def main():
    if len(sys.argv) < 2:
        stop(2, "usage: patch_dist.py <dist> [--check | --restore <stamp>]")
    dist = sys.argv[1]
    mode = sys.argv[2] if len(sys.argv) > 2 else ""

    if mode == "--restore":
        stamp = sys.argv[3] if len(sys.argv) > 3 else stop(2, "--restore needs a stamp")
        plan = []
        for rel, _ in FILES:
            path = os.path.join(dist, rel)
            bak, summ = "%s.bak-%s-%s" % (path, TAG, stamp), "%s.sum-%s-%s" % (path, TAG, stamp)
            if not (os.path.isfile(bak) and os.path.isfile(summ)):
                continue
            if sha(open(path, encoding="utf-8").read()) != open(summ).read().strip():
                stop(6, "%s changed after this patch wrote it; putting the original back would undo that change too" % rel)
            plan.append((path, bak, rel))
        if not plan:
            stop(6, "no originals kept under stamp %s" % stamp)
        for path, bak, rel in plan:
            write(path, open(bak, encoding="utf-8").read())
            print("restored %s" % rel)
        return

    work = []
    for rel, edits in FILES:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path):
            stop(4, "%s not found" % path)
        src = open(path, encoding="utf-8").read()
        if MARKER in src:
            print("%s: already patched" % rel)
            continue
        out = src
        for anchor, repl in edits:
            n = out.count(anchor)
            if n != 1:
                stop(4, "%s: the code is not what this patch was cut for (anchor found %d times)" % (rel, n))
            out = out.replace(anchor, repl)
        work.append((path, rel, src, out))

    if mode == "--check":
        for _, rel, _, _ in work:
            print("%s: would patch" % rel)
        return
    stamp = os.environ.get("PATCH_STAMP")
    for path, rel, src, out in work:
        if stamp:
            with open("%s.bak-%s-%s" % (path, TAG, stamp), "w", encoding="utf-8") as f:
                f.write(src)
            with open("%s.sum-%s-%s" % (path, TAG, stamp), "w") as f:
                f.write(sha(out))
        write(path, out)
        print("patched %s" % rel)


if __name__ == "__main__":
    main()
