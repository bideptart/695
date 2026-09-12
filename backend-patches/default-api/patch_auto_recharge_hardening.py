#!/usr/bin/env python3
"""Make auto-recharge impossible to double-charge: one runner, one charge per company.

Applied to the COMPILED dist on api2:
    dist/controllers/CronController.js

Why (money)
-----------
`autoRechargeLowBalanceHandler` (every 2 minutes) loaded EVERY user, ran them
all in PARALLEL, and created a Stripe PaymentIntent per qualifying USER with no
idempotency key. Three ways that double-charges a company: two enabled users in
one company (two intents), the same tick running on two boxes at once
(mcm-new instance 0 and mcm-ucaas3 both run crons against one DB; the guard
was a per-process static), and a retried/overlapping tick before the webhook
had credited the wallet. Confirmed in source 10 Sep; the plan-renew, DID-renew
and storage charges in the same file all already build an idempotency key -
this one did not.

How (no migration, no schema change)
-----------------------------------
1. A MySQL advisory lock `GET_LOCK('cron:auto-recharge', 0)` at the top: only
   one box/instance runs a tick; losers log "lock held elsewhere" and skip.
2. ONE candidate per company (the first enabled user with a primary card whose
   company balance is under their threshold) - never one per user.
3. Companies are processed SEQUENTIALLY, not with Promise.allSettled.
4. `stripe.paymentIntents.create(params, { idempotencyKey })` with the key
   `auto-recharge:<company_uuid>:<15-minute bucket>`: Stripe collapses any
   duplicate within the window to one charge, across every process.
5. An in-process 15-minute minimum interval per company as a second belt.
Alerts, metadata and the failure paths are unchanged. Same logic written into
src/controllers/CronController.ts so source and dist match.

Usage
-----
    python3 patch_auto_recharge_hardening.py --check [DIST_ROOT]
    python3 patch_auto_recharge_hardening.py [DIST_ROOT]
Idempotent; replaces the whole compiled method between two unique method
signatures; asserts both once; backs up; node --check's the result.
"""
import io
import os
import shutil
import subprocess
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "controllers/CronController.js"

START = "    autoRechargeLowBalanceHandler() {\n"
END = "    renewZohoWebhookSubscriptionsCron() {\n"
STATIC_OLD = "\nCronController.isAutoRechargeLowBalanceRunning = false;\n"
STATIC_NEW = "\nCronController.isAutoRechargeLowBalanceRunning = false;\nCronController.autoRechargeLastRun = new Map();\n"

NEW_METHOD = r'''    async autoRechargeLowBalanceHandler() {
        if (CronController.isAutoRechargeLowBalanceRunning) {
            return true;
        }
        CronController.isAutoRechargeLowBalanceRunning = true;
        let gotLock = false;
        try {
            // One runner across every box and pm2 instance: a non-blocking MySQL
            // advisory lock. Whoever loses the race skips this tick entirely.
            try {
                const [rows] = await database_1.sequelize.query("SELECT GET_LOCK('cron:auto-recharge', 0) AS got");
                gotLock = Array.isArray(rows) && rows.length > 0 && Number(rows[0].got) === 1;
            }
            catch (e) {
                gotLock = false;
            }
            if (!gotLock) {
                console.log("CRON:- autoRechargeLowBalanceHandler: lock held elsewhere, skipped");
                return true;
            }
            const users = await User_1.default.findAll({
                attributes: ["uuid", "company_uuid", "auto_recharge_setting", "extension", "caller_id"],
                include: [
                    {
                        model: Company_1.default,
                        as: "company",
                        required: false,
                        attributes: ["uuid", "amount", "stripe_token"],
                    },
                ],
            });
            // ONE candidate per company, never one per user: the first enabled
            // user whose company balance is under their threshold.
            const byCompany = new Map();
            for (const user of users) {
                const companyUuid = user && user.company ? String(user.company.uuid || "") : "";
                if (!companyUuid || byCompany.has(companyUuid)) continue;
                const setting = (user && user.auto_recharge_setting) || {};
                if (setting.enabled !== true) continue;
                const balance = Number(user.company.amount);
                const threshold = Number(setting.threshold_amount);
                if (!(balance && threshold) || !(balance < threshold)) continue;
                byCompany.set(companyUuid, user);
            }
            const MIN_INTERVAL_MS = 15 * 60 * 1000;
            const bucket = Math.floor(Date.now() / MIN_INTERVAL_MS);
            for (const [companyUuid, user] of byCompany) {
                const last = CronController.autoRechargeLastRun.get(companyUuid) || 0;
                if (Date.now() - last < MIN_INTERVAL_MS) continue;
                const getCard = await Card_1.default.findOne({ where: { user_uuid: user.uuid, is_primary: 1 } });
                const amount_balance = user.company.amount;
                const threshold_amount = Number(user.auto_recharge_setting.threshold_amount);
                const refill_amount = user.auto_recharge_setting.refill_amount;
                const payment_method_id = getCard ? getCard.payment_method_id : undefined;
                if (!payment_method_id) {
                    this.ingestAutoRechargeFailureAlert(user, {
                        threshold_amount, refill_amount, balance: amount_balance,
                        message: "Primary payment method not found.",
                    });
                    continue;
                }
                try {
                    const stripeDetails = await CommonHelper_1.default.getStripeDetails(companyUuid);
                    const stripe = new stripe_1.default(stripeDetails.stripe_secret_key);
                    const paymentMethod = await stripe.paymentMethods.retrieve(payment_method_id);
                    if (!paymentMethod || !paymentMethod.card) {
                        this.ingestAutoRechargeFailureAlert(user, {
                            threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                            message: "Primary payment method is invalid or not a card.",
                        });
                        continue;
                    }
                    // The idempotency key is what makes a duplicate impossible:
                    // the same company in the same 15-minute window always maps
                    // to the same key, and Stripe returns the first intent instead
                    // of creating a second one.
                    const idempotencyKey = "auto-recharge:" + companyUuid + ":" + bucket;
                    const paymentIntent = await stripe.paymentIntents.create({
                        amount: refill_amount * 100,
                        currency: "usd",
                        customer: user.company.stripe_token,
                        payment_method: payment_method_id,
                        confirm: true,
                        off_session: true,
                        metadata: {
                            purpose: "auto_recharge",
                            user_id: user.uuid,
                            company_id: companyUuid,
                            triggered_by: "cron_job",
                            threshold_amount,
                            refill_amount,
                            balance: amount_balance,
                            notification_message: `Auto recharge of amount $${refill_amount} has been successful`,
                            ip_address: null,
                            user_agent: null,
                        },
                    }, { idempotencyKey });
                    CronController.autoRechargeLastRun.set(companyUuid, Date.now());
                    if (paymentIntent.status !== "succeeded" &&
                        paymentIntent.status !== "requires_capture" &&
                        paymentIntent.status !== "processing") {
                        this.ingestAutoRechargeFailureAlert(user, {
                            threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                            payment_intent_id: paymentIntent.id, status: paymentIntent.status,
                            message: (paymentIntent.last_payment_error && paymentIntent.last_payment_error.message) ||
                                `Auto recharge payment returned status: ${paymentIntent.status}`,
                        });
                    }
                }
                catch (error) {
                    this.ingestAutoRechargeFailureAlert(user, {
                        threshold_amount, refill_amount, balance: amount_balance, payment_method_id,
                        status: (error && (error.statusCode || error.status)) || null,
                        message: (error && error.message) || "Auto recharge payment failed.",
                    });
                    console.error("CRON:- autoRechargeLowBalanceHandler:", {
                        success: false,
                        message: `Error during payment: ${error && error.message}`,
                    });
                }
            }
            return true;
        }
        catch (error) {
            console.error(`CRON:- autoRechargeLowBalanceHandler failed: ${(error && error.message) || error}`);
            return false;
        }
        finally {
            if (gotLock) {
                try {
                    await database_1.sequelize.query("SELECT RELEASE_LOCK('cron:auto-recharge')");
                }
                catch (e) { }
            }
            CronController.isAutoRechargeLowBalanceRunning = false;
        }
    }
'''
APPLIED_MARKER = "cron:auto-recharge"


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    dist = args[0] if args else DIST_DEFAULT
    target = os.path.join(dist, TARGET_REL)
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    for name, anchor in (("method start", START), ("next-method end", END), ("static init", STATIC_OLD)):
        if src.count(anchor) != 1:
            raise SystemExit("ABORT: expected one %s anchor, found %d" % (name, src.count(anchor)))
    s = src.index(START)
    e = src.index(END)
    if e <= s:
        raise SystemExit("ABORT: end anchor precedes start anchor")
    for ident in ("database_1", "User_1", "Company_1", "Card_1", "CommonHelper_1", "stripe_1"):
        if ("const %s =" % ident) not in src:
            raise SystemExit("ABORT: compiled identifier %s not found in file" % ident)
    out = src[:s] + NEW_METHOD + src[e:]
    out = out.replace(STATIC_OLD, STATIC_NEW, 1)
    if out.count(APPLIED_MARKER) < 2 or "autoRechargeLastRun = new Map()" not in out:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: all anchors + identifiers matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-autorecharge-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    r = subprocess.run(["node", "--check", target], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: node --check failed, restored backup:\n%s" % r.stderr.decode("utf-8", "replace"))
    print("applied. backup: %s" % backup)
    print("pm2 reload default-api (cluster). Crons run on instance 0 only.")


if __name__ == "__main__":
    main()
