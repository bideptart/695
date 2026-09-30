#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Every number given away with a licence is on a timer nobody set.

Applied to the COMPILED dist on the runtime host:
    dist/controllers/CronController.js   (two crons, three edits)

What is wrong
-------------
`did_numbers.renewal_date` is read as a deletion trigger by one cron and
advanced by exactly one thing: the Stripe webhook branch for
`triggered_by === 'did_renew'` (PaymentController.js:3163). So a number whose
renewal is never *billed* has a date that never moves.

    didPlanRenewalCron        (00:10 daily)  selects renewal_date <= today
                                             type "F"  ->  continue, no charge,
                                             and nothing advances the date
    cleanupDeletedDIDNumbersCron (02:30 daily)  one blanket UPDATE:
                                             renewal_date <= today-30d
                                             ->  deleted_at = now()
                              ... and 30 days after that, released at DIDWW
                                  and hard-deleted.

An included number is never billed, so its date never moves, so it is soft
deleted 30 days after its first renewal date and returned to the carrier 30 days
after that. Nobody is told.

Measured on the live database, 2026-09-11. Seven live numbers, six of them "F":

    id 29  +12135103420  F  1.150   renewal 2026-09-29  gone from the portal
                                    2026-10-29, released at DIDWW 2026-11-28
    id 32  +12135107512  F  1.150   renewal 2026-10-03  -> 2026-11-02 / 2026-12-02
    id 33  +16059713935  F  1.150   renewal 2026-10-03  -> 2026-11-02 / 2026-12-02
    id 34  +15155814131  F  1.150   renewal 2026-10-03  -> 2026-11-02 / 2026-12-02
    id 36  +19398148021  F  0.000   renewal 2026-10-07  -> 2026-11-06 / 2026-12-06
    id 37  +16592427181  F  0.700   renewal 2026-10-07  -> 2026-11-06 / 2026-12-06
    id 38  +16599016073  P  7.670   renewal 2026-10-11  (survives only if the
                                    charge AND its webhook both succeed)

The same silent deletion catches paid numbers through four other paths, all of
which `continue` before any date is advanced: no primary card on the company,
company row missing, the Stripe charge failing (and there is no dunning mail),
or the charge succeeding while its webhook never arrives.

The deletion rule, read plainly, is "we could not bill you for 30 days". It was
being applied to numbers we had decided never to bill.

What this changes
-----------------
1. didPlanRenewalCron: an included number ("F") renews WITH THE PLAN, free. The
   branch also moves ABOVE the primary-card lookup, because a company with no
   card on file never reached it. While the plan is ACTIVE the date is pushed to
   the plan's own expiry and never nearer than 30 days out, so the deletion
   window cannot be reached. If the plan is NOT active the date is deliberately
   left alone - that is the one case where a number should age out, and it now
   does so through the guard below instead of silently here.

2. didPlanRenewalCron: a paid number with a zero or missing price advances its
   date and charges nothing, rather than sending Stripe an empty charge.

3. cleanupDeletedDIDNumbersCron: the blanket UPDATE becomes a per-row decision
   that keeps (a) every included number, (b) every number whose company still
   holds an ACTIVE plan, and (c) every number whose company row cannot be read.
   Each kept row logs the reason; each removed row logs the plan status that
   justified it.

What this does NOT change
-------------------------
The 30-day and 60-day timings stay exactly as they are - nothing gets shorter.
No schema change, no new column, no migration. It does not add the customer-
facing grace ladder (on-hold notice, in-app banner, suspended state before
release) that the reference products use; that needs a notification path and an
admin screen and is a separate piece of work. And it does not touch the 30 rows
already sitting soft-deleted: `deleted_did_numbers` is empty, so the purge half
has never once completed, and those rows need the broken v3 release endpoint
fixed before anything sensible can happen to them.

Usage
-----
    python3 patch_did_renewal_never_deletes_included.py --check [DIST_ROOT]
    python3 patch_did_renewal_never_deletes_included.py [DIST_ROOT]

DIST_ROOT defaults to /var/www/prod/default-api/dist
Restart after applying:  pm2 reload default-api
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "controllers/CronController.js"
APPLIED_MARKER = "Included numbers renew with the plan, at no charge."

# ---------------------------------------------------------------- edit 1 of 3
RENEW_OLD = """                            attributes: ['uuid', 'plan_uuid', 'stripe_token']
                        });
                        if (!company) {
                            console.log("CRON:- didPlanRenewalCron company not found. Skipping DID.");
                            continue;
                        }
"""

RENEW_NEW = """                            attributes: ['uuid', 'plan_uuid', 'stripe_token', 'plan_status', 'plan_expiration_date']
                        });
                        if (!company) {
                            console.log("CRON:- didPlanRenewalCron company not found. Skipping DID.");
                            continue;
                        }
                        // Included numbers renew with the plan, at no charge.
                        //
                        // This used to sit below the primary-card lookup and simply
                        // `continue`. Nothing else advances renewal_date - only the
                        // did_renew Stripe webhook does - so an included number kept the
                        // date its purchase gave it, and cleanupDeletedDIDNumbersCron
                        // soft-deletes anything 30 days past renewal_date. Every number
                        // handed out with a licence was on a timer nobody set.
                        //
                        // While the plan is ACTIVE the date follows the plan's own expiry
                        // and is never nearer than 30 days out, so the deletion window
                        // cannot be reached. If the plan is not ACTIVE the date is left
                        // alone on purpose: that is the one case where a number should age
                        // out, and it does so through the guard in
                        // cleanupDeletedDIDNumbersCron, which can say why.
                        if (String((did === null || did === void 0 ? void 0 : did.type) || "").toUpperCase() === "F") {
                            const planStatus = String((company === null || company === void 0 ? void 0 : company.plan_status) || "").toUpperCase();
                            if (planStatus !== "ACTIVE") {
                                console.log(`CRON:- didPlanRenewalCron included DID ${did === null || did === void 0 ? void 0 : did.did_number} NOT extended: company ${company.uuid} plan_status=${planStatus || "unknown"}. Held, not billed, not purged while the account is unresolved.`);
                                continue;
                            }
                            const includedFloor = (0, moment_1.default)().add(30, "days");
                            const includedPlanEnd = (company === null || company === void 0 ? void 0 : company.plan_expiration_date)
                                ? (0, moment_1.default)(company.plan_expiration_date)
                                : null;
                            const includedNext = (includedPlanEnd && includedPlanEnd.isValid() && includedPlanEnd.isAfter(includedFloor))
                                ? includedPlanEnd
                                : includedFloor;
                            yield DIDNumber_1.default.update({ renewal_date: includedNext.format("YYYY-MM-DD") }, { where: { uuid: did === null || did === void 0 ? void 0 : did.uuid } });
                            console.log(`CRON:- didPlanRenewalCron included DID ${did === null || did === void 0 ? void 0 : did.did_number} renewed with the plan to ${includedNext.format("YYYY-MM-DD")} at no charge.`);
                            continue;
                        }
"""

# ---------------------------------------------------------------- edit 2 of 3
ZERO_OLD = """                        if ((did === null || did === void 0 ? void 0 : did.type) === "F") {
                            console.log("CRON:- didPlanRenewalCron free or zero-cost DID, skipping billing.");
                            continue;
                        }
"""

ZERO_NEW = """                        // type "F" is handled above, before the card lookup. What reaches
                        // here is a paid number, so a zero or missing price is a data
                        // fault rather than a free number: advance the date and charge
                        // nothing, instead of sending Stripe an empty charge and leaving
                        // the row to age into the deletion window.
                        if (!(Number(did_cost) > 0)) {
                            const zeroCostRenewal = (0, moment_1.default)().add(30, "days").format("YYYY-MM-DD");
                            yield DIDNumber_1.default.update({ renewal_date: zeroCostRenewal }, { where: { uuid: did === null || did === void 0 ? void 0 : did.uuid } });
                            console.log(`CRON:- didPlanRenewalCron DID ${did === null || did === void 0 ? void 0 : did.did_number} has monthly_cost ${String(did_cost)}; nothing to bill. Renewal date moved to ${zeroCostRenewal}.`);
                            continue;
                        }
"""

# ---------------------------------------------------------------- edit 3 of 3
CLEAN_OLD = """            const renewalDateCutoff = (0, moment_1.default)().subtract(30, "days").format("YYYY-MM-DD");
            const [softDeletedByRenewal] = yield DIDNumber_1.default.update({
                deleted_at: new Date(),
            }, {
                where: {
                    deleted_at: {
                        [sequelize_1.Op.is]: null,
                    },
                    renewal_date: {
                        [sequelize_1.Op.not]: null,
                        [sequelize_1.Op.lte]: renewalDateCutoff,
                    },
                },
            });
            if (softDeletedByRenewal > 0) {
                console.log(`CRON:- cleanupDeletedDIDNumbersCron marked ${softDeletedByRenewal} DID numbers as deleted because renewal_date is older than 30 days.`);
            }
"""

CLEAN_NEW = """            // A number is removed for a stale renewal_date only when the account
            // itself has lapsed. This was one blanket UPDATE: everything 30 days
            // past renewal_date was soft-deleted, and 30 days later released at
            // the carrier and purged - with no regard for whether anyone had ever
            // tried to bill it. Included numbers are never billed, so their date
            // never moved and they aged out on a timer nobody set.
            //
            // Three rules now, and every kept row says why it was kept:
            //   - an included number is never removed for a stale date;
            //   - a number whose company still holds an ACTIVE plan is never
            //     removed. An overdue renewal is a billing problem; taking the
            //     customer's number away is not the way to raise it;
            //   - if the company row cannot be read, nothing is removed. A
            //     number is not destroyed on missing information.
            const renewalDateCutoff = (0, moment_1.default)().subtract(30, "days").format("YYYY-MM-DD");
            const staleRows = yield DIDNumber_1.default.findAll({
                where: {
                    deleted_at: {
                        [sequelize_1.Op.is]: null,
                    },
                    renewal_date: {
                        [sequelize_1.Op.not]: null,
                        [sequelize_1.Op.lte]: renewalDateCutoff,
                    },
                },
                attributes: ["uuid", "did_number", "type", "company_uuid", "renewal_date"],
            });
            let softDeletedByRenewal = 0;
            let keptIncluded = 0;
            let keptActivePlan = 0;
            let keptUnknownCompany = 0;
            for (const stale of staleRows) {
                if (String(stale.type || "").toUpperCase() === "F") {
                    keptIncluded += 1;
                    console.log(`CRON:- cleanupDeletedDIDNumbersCron KEEPING included DID ${stale.did_number} (renewal_date ${stale.renewal_date}). Included numbers are not billed and are not removed for a stale date.`);
                    continue;
                }
                const staleCompany = stale.company_uuid
                    ? yield Company_1.default.findOne({
                        where: { uuid: stale.company_uuid },
                        attributes: ["uuid", "plan_status"],
                    })
                    : null;
                if (!staleCompany) {
                    keptUnknownCompany += 1;
                    console.error(`CRON:- cleanupDeletedDIDNumbersCron KEEPING DID ${stale.did_number}: company ${String(stale.company_uuid)} could not be read. Not removing a number on missing information.`);
                    continue;
                }
                if (String(staleCompany.plan_status || "").toUpperCase() === "ACTIVE") {
                    keptActivePlan += 1;
                    console.log(`CRON:- cleanupDeletedDIDNumbersCron KEEPING DID ${stale.did_number}: company ${staleCompany.uuid} plan is ACTIVE. Renewal is overdue, which is a billing problem, not a reason to take the number away.`);
                    continue;
                }
                yield DIDNumber_1.default.update({ deleted_at: new Date() }, { where: { uuid: stale.uuid } });
                softDeletedByRenewal += 1;
                console.log(`CRON:- cleanupDeletedDIDNumbersCron removing DID ${stale.did_number}: renewal_date ${stale.renewal_date} is over 30 days old and company ${staleCompany.uuid} plan_status=${String(staleCompany.plan_status)}.`);
            }
            if (softDeletedByRenewal > 0) {
                console.log(`CRON:- cleanupDeletedDIDNumbersCron marked ${softDeletedByRenewal} DID numbers as deleted because renewal_date is older than 30 days and the account has lapsed.`);
            }
            if (keptIncluded || keptActivePlan || keptUnknownCompany) {
                console.log(`CRON:- cleanupDeletedDIDNumbersCron kept ${keptIncluded} included, ${keptActivePlan} on an active plan, ${keptUnknownCompany} with an unreadable company.`);
            }
"""

EDITS = (
    ("renewal: included numbers follow the plan", RENEW_OLD, RENEW_NEW),
    ("renewal: zero-cost paid row is not charged", ZERO_OLD, ZERO_NEW),
    ("cleanup: no blanket soft-delete", CLEAN_OLD, CLEAN_NEW),
)


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    dist_root = args[0] if args else DIST_DEFAULT
    path = os.path.join(dist_root, TARGET_REL)

    if not os.path.exists(path):
        raise SystemExit("missing file: %s" % path)

    text = io.open(path, encoding="utf-8").read()

    if APPLIED_MARKER in text:
        print("SKIP  %s - already applied" % TARGET_REL)
        return

    for label, old, _new in EDITS:
        count = text.count(old)
        if count != 1:
            raise SystemExit(
                "ABORT: anchor for '%s' matched %d times, expected exactly 1. "
                "Nothing written." % (label, count)
            )
        print("OK    anchor matched once - %s" % label)

    if check_only:
        print("\n--check: 3 edits ready, nothing written")
        return

    for _label, old, new in EDITS:
        text = text.replace(old, new, 1)

    io.open(path, "w", encoding="utf-8").write(text)
    print("PATCHED %s" % path)
    print("\nDone. Restart required:  pm2 reload default-api")


if __name__ == "__main__":
    main()
