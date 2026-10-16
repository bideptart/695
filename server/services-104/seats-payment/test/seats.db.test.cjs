/* The seats-payment fix, end to end, on a PATCHED COPY of default-api's dist
 * against a throwaway MySQL that has the live database's table definitions
 * (no rows). Stripe is a fake in this file: nothing leaves the test network.
 *
 *   SEATS_DIST=<patched dist> DB_HOST=.. DB_PORT=.. DB_USER=.. DB_PASSWORD=.. DB_NAME=.. node seats.db.test.cjs
 *
 * UserController.addMember runs for real: the validation, the price, the
 * PaymentIntent decision, the transaction, User.bulkCreate, Company.update,
 * company_licenses, company_audit_logs and payment_intent_uses. Only the
 * pieces that would call out (Stripe, mail, SMS, the breached-password API)
 * or need a full tenant (role resolution, company policy) are replaced.
 *
 * Prints TAP-like lines and "# pass N" / "# fail N"; exits 1 on any failure.
 */
"use strict";
const assert = require("assert");
const path = require("path");

const DIST = path.resolve(process.env.SEATS_DIST || "");
if (!process.env.SEATS_DIST) {
    console.error("SEATS_DIST is required");
    process.exit(2);
}
const need = (rel) => require(path.join(DIST, rel));

const { sequelize } = need("config/database");
const { QueryTypes } = require(require.resolve("sequelize", { paths: [DIST] }));
const UserController = need("controllers/UserController").default;
const stripeHelper = need("helpers/stripeHelper");
const CommonHelper = need("helpers/CommonHelper").default;
const RoleResolverService = need("services/RoleResolverService").default;
const roleGuard = need("helpers/roleGuard");
const DeletedUserService = need("services/DeletedUserService").default;
const ScimService = need("services/ScimService");
const CompanyPolicyService = need("services/CompanyPolicyService").default;
const UserInviteService = need("services/UserInviteService").default;
const { SmsController } = need("controllers/SmsController");
const Company = need("models/Company").default;
const seats = need("helpers/seatsPayment695");

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const exec = (sql, replacements) => sequelize.query(sql, { replacements });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- the fake Stripe ---------------- */
const fake = {
    intents: new Map(),
    calls: { create: 0, retrieve: [] },
    nextCreateStatus: "succeeded",
    seq: 0,
    reset() { this.calls = { create: 0, retrieve: [] }; this.nextCreateStatus = "succeeded"; },
    put(fields) {
        const id = fields.id || `pi_test${String(++this.seq).padStart(6, "0")}seats`;
        const metadata = {};
        for (const [k, v] of Object.entries(fields.metadata || {}))
            if (v !== undefined && v !== null) metadata[k] = String(v);
        const intent = Object.assign({ object: "payment_intent", currency: "usd", amount_received: fields.status === "succeeded" ? fields.amount : 0 }, fields, { id, metadata });
        this.intents.set(id, intent);
        return intent;
    },
    succeed(id) { const pi = this.intents.get(id); pi.status = "succeeded"; pi.amount_received = pi.amount; return pi; },
};
stripeHelper.createPaymentIntent = async (amount, currency, customer, payment_method, metadata, company_uuid) => {
    fake.calls.create++;
    const status = fake.nextCreateStatus;
    const pi = fake.put({ amount: Math.round(amount), currency, customer, payment_method, metadata, status, company_for_keys: company_uuid });
    return { success: true, data: Object.assign({}, pi, { client_secret: `${pi.id}_secret_abc`, status }) };
};
stripeHelper.retrievePaymentIntent = async (id, company_uuid) => {
    fake.calls.retrieve.push({ id, company_uuid });
    await sleep(15);
    const pi = fake.intents.get(id);
    if (!pi) {
        const error = new Error(`No such payment_intent: '${id}'`);
        error.type = "StripeInvalidRequestError";
        throw error;
    }
    return JSON.parse(JSON.stringify(pi));
};
stripeHelper.updatePaymentIntentMetadata = async () => ({ success: true });

/* ---------------- the rest that would call out ---------------- */
const PLAN_COST = 30;      // per seat, whole period
const TAX_RATE = 0.10;
CommonHelper.isBreachedPassword = async () => false;
CommonHelper.getPlanCost = async () => PLAN_COST;
CommonHelper.calculateRemainingAndPlanDays = async () => ({ remainingDays: 30, planDays: 30 });
CommonHelper.getCalculatedTaxDetail = async (tax_calculation_id, actual_cost, licenses) => {
    const sub = Number(actual_cost) * Number(licenses);
    const tax = Number((sub * TAX_RATE).toFixed(2));
    const total_cost = Number((sub + tax).toFixed(2));
    return { total_cost, taxResponse: { tax_calculation_id, tax_amount: tax, tax_percentage: TAX_RATE * 100, total_amount: total_cost } };
};
CommonHelper.saveCard = async (userData) => {
    const [row] = await q("SELECT stripe_token FROM companies WHERE uuid = ?", [userData.company_uuid]);
    return { success: true, customer_id: row && row.stripe_token };
};
RoleResolverService.resolveCaller = async () => ({ role: "OWNER" });
RoleResolverService.resolveRequestedRole = async () => ({ ok: true, role: { systemRole: "AGENT", roleUuid: null, customRoleUuid: null } });
roleGuard.decideNewMemberRole = () => ({ ok: true });
DeletedUserService.purgeExpired = async () => undefined;
ScimService.allowedDomainsFor = async () => [];
CompanyPolicyService.seedNewUserSettings = async (_u, settings) => ({ settings });
UserInviteService.createInvite = async () => ({ token: "t" });
UserInviteService.sendInviteEmail = async () => true;
SmsController.sendNotification = async () => undefined;

const controller = new UserController();

/* ---------------- fixtures ---------------- */
const PLAN = "plan-0000-seats-test";
const COMPANIES = {
    A: { uuid: "c0000000-0000-4000-8000-00000000000a", cus: "cus_testA", licenses: 2, existing: 2 },
    B: { uuid: "c0000000-0000-4000-8000-00000000000b", cus: "cus_testB", licenses: 2, existing: 2 },
    F: { uuid: "c0000000-0000-4000-8000-00000000000f", cus: "cus_testF", licenses: 5, existing: 1 },
    G: { uuid: "c0000000-0000-4000-8000-000000000009", cus: "cus_testG", licenses: 2, existing: 1 },
};
let seqPerson = 0;
const person = (tag) => {
    seqPerson++;
    return { first_name: "Test", last_name: `P${seqPerson}`, email: `${tag || "p"}${seqPerson}@example.com`, extension: 5000 + seqPerson, role: "Agent", password: "Xq7#mL2!vR9p" };
};

async function seed() {
    await exec("INSERT INTO plans (uuid, plan_name) VALUES (?, 'Seats test plan')", [PLAN]).catch(() => undefined);
    for (const c of Object.values(COMPANIES)) {
        await exec("DELETE FROM users WHERE company_uuid = ?", [c.uuid]);
        await exec("DELETE FROM company_licenses WHERE company_uuid = ?", [c.uuid]);
        await exec("DELETE FROM companies WHERE uuid = ?", [c.uuid]);
        await Company.create({
            uuid: c.uuid, name: `Seats ${c.cus}`, db_name: `mcm_seats_${c.cus.toLowerCase()}`, licenses: c.licenses, plan_uuid: PLAN, plan_duration: 1,
            stripe_token: c.cus, plan_expiration_date: "2099-01-01", plan_status: "ACTIVE",
            purchase_plan_detail: JSON.stringify({ plan_cost: PLAN_COST }),
        });
        for (let i = 0; i < c.existing; i++) {
            await exec("INSERT INTO users (uuid, company_uuid, first_name, last_name, email, extension, role, status, password, created_at, updated_at) VALUES (UUID(), ?, 'Old', ?, ?, ?, 'ADMIN', 'ACTIVE', 'x', NOW(), NOW())",
                [c.uuid, `U${i}`, `old${i}.${c.cus}@example.com`, 1000 + i]);
        }
    }
}

const state = async (c) => {
    const [co] = await q("SELECT licenses FROM companies WHERE uuid = ?", [c.uuid]);
    const [u] = await q("SELECT COUNT(*) AS n FROM users WHERE company_uuid = ? AND deleted_at IS NULL", [c.uuid]);
    const [p] = await q("SELECT COUNT(*) AS n FROM payment_intent_uses WHERE company_uuid = ?", [c.uuid]);
    return { licenses: Number(co.licenses), users: Number(u.n), uses: Number(p.n) };
};
const audits = (c) => q("SELECT action, outcome, status_code, changes FROM company_audit_logs WHERE company_uuid = ? AND action = 'people.add.payment_refused' ORDER BY id", [c.uuid]);
const openTrx = async () => Number((await q("SELECT COUNT(*) AS n FROM information_schema.INNODB_TRX", []))[0].n);

async function call(c, body) {
    const req = {
        auth: { company_uuid: c.uuid, email: `admin.${c.cus}@example.com`, uuid: "a0000000-0000-4000-8000-000000000001", domain: "example.com", extension: "1000", caller_id: "", role: "ADMIN", first_name: "Ad", last_name: "Min" },
        body: Object.assign({ site_uuid: null, send_invite: false }, body),
        headers: {}, ip: "127.0.0.1", get() { return undefined; },
    };
    const res = {
        statusCode: 200, body: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.body = payload; return this; },
        send(payload) { this.body = payload; return this; },
    };
    await controller.addMember(req, res);
    return res;
}
const payment = (extra) => Object.assign({ payment_method_id: "pm_card_visa", tax_calculation_id: "taxcalc_seats_1" }, extra || {});
const code = (res) => res.body && res.body.data && res.body.data.code;
const PRICE_ONE = Math.round((PLAN_COST + PLAN_COST * TAX_RATE) * 100);     // 3300 cents for one paid seat
const goodMeta = (c, seatsN, people, extra) => Object.assign({
    triggered_by: "add_member", company_uuid: c.uuid, total_license: seatsN, tax_calculation_id: "taxcalc_seats_1",
    seat_order: people ? seats.seatOrder(c.uuid, people) : undefined,
}, extra || {});

/* ---------------- runner ---------------- */
const results = [];
async function test(name, fn) {
    try {
        await fn();
        results.push([true, name]);
        console.log(`ok ${results.length} - ${name}`);
    }
    catch (error) {
        results.push([false, name]);
        console.log(`not ok ${results.length} - ${name}`);
        console.log(`  # ${String(error && error.stack || error).split("\n").slice(0, 4).join("\n  # ")}`);
    }
}

(async () => {
    await seed();
    const { A, B, F, G } = COMPANIES;

    await test("the patched controller and helper carry the marker", async () => {
        const fs = require("fs");
        assert.ok(fs.readFileSync(path.join(DIST, "controllers/UserController.js"), "utf8").includes("MCM_SEATS_PAYMENT_V1"));
        assert.strictEqual(seats.MARKER, "MCM_SEATS_PAYMENT_V1");
    });

    await test("forged payment.status 'confirmed' with no PaymentIntent -> 402, nobody added, no licence, audited", async () => {
        fake.reset();
        const before = await state(A);
        const res = await call(A, { users: [person()], payment: payment({ status: "confirmed" }) });
        assert.strictEqual(res.statusCode, 402, JSON.stringify(res.body));
        assert.strictEqual(code(res), "NO_PAYMENT_REFERENCE");
        assert.deepStrictEqual(await state(A), before);
        assert.strictEqual(fake.calls.create, 0, "no PaymentIntent is created on the forged path");
        const rows = await audits(A);
        const last = rows[rows.length - 1];
        assert.strictEqual(last.status_code, 402);
        assert.strictEqual(last.outcome, "denied");
        assert.ok(!String(last.changes).includes("@"), "the audit row carries no e-mail");
    });

    await test("forged payment.status with an invented pi_ id -> 402 PAYMENT_NOT_FOUND", async () => {
        const before = await state(A);
        const res = await call(A, { users: [person()], payment: payment({ status: "confirmed", payment_intent_id: "pi_doesnotexist0001" }) });
        assert.strictEqual(res.statusCode, 402);
        assert.strictEqual(code(res), "PAYMENT_NOT_FOUND");
        assert.deepStrictEqual(await state(A), before);
    });

    await test("a Checkout Session / non-PaymentIntent id -> 402 NOT_A_PAYMENT_INTENT", async () => {
        const res = await call(A, { users: [person()], payment: payment({ status: "confirmed", payment_intent_id: "cs_test_a1b2c3d4e5" }) });
        assert.strictEqual(res.statusCode, 402);
        assert.strictEqual(code(res), "NOT_A_PAYMENT_INTENT");
    });

    let serverIntent;
    await test("normal flow: server-created PaymentIntent succeeds -> provisioned once, use recorded", async () => {
        fake.reset();
        const before = await state(A);
        const people = [person()];
        const res = await call(A, { users: people, payment: payment() });
        assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
        assert.strictEqual(fake.calls.create, 1);
        const after = await state(A);
        assert.deepStrictEqual(after, { licenses: before.licenses + 1, users: before.users + 1, uses: before.uses + 1 });
        serverIntent = [...fake.intents.values()].pop();
        assert.strictEqual(serverIntent.amount, PRICE_ONE);
        assert.strictEqual(serverIntent.metadata.seat_order, seats.seatOrder(A.uuid, people), "the server's PaymentIntent names the people it pays for");
        const [use] = await q("SELECT purpose, seats, amount_cents, currency, source FROM payment_intent_uses WHERE payment_intent_id = ?", [serverIntent.id]);
        assert.deepStrictEqual(Object.assign({}, use), { purpose: "add_member", seats: 1, amount_cents: PRICE_ONE, currency: "usd", source: "server" });
    });

    await test("replaying that spent PaymentIntent as 'confirmed' for other people -> 409, nothing added", async () => {
        const before = await state(A);
        const res = await call(A, { users: [person()], payment: payment({ status: "confirmed", payment_intent_id: serverIntent.id }) });
        assert.strictEqual(res.statusCode, 409);
        assert.strictEqual(code(res), "PAYMENT_ALREADY_USED");
        assert.deepStrictEqual(await state(A), before);
        const rows = await audits(A);
        assert.strictEqual(rows[rows.length - 1].outcome, "rejected");
    });

    await test("3-D Secure: requires_action -> nobody added and no transaction left open; confirmed PaymentIntent -> provisioned once", async () => {
        fake.reset();
        fake.nextCreateStatus = "requires_action";
        const before = await state(A);
        const people = [person("tds")];
        const first = await call(A, { users: people, payment: payment() });
        assert.strictEqual(first.statusCode, 200);
        assert.strictEqual(first.body.data.result.requires_action, true);
        assert.ok(String(first.body.data.result.client_secret).includes("_secret_"));
        assert.deepStrictEqual(await state(A), before);
        assert.strictEqual(await openTrx(), 0, "the requires_action path leaves no open transaction");
        const pi = [...fake.intents.values()].pop();
        // The browser sends it again before 3-D Secure finished: refused.
        const early = await call(A, { users: people, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
        assert.strictEqual(early.statusCode, 402);
        assert.strictEqual(code(early), "PAYMENT_NOT_COMPLETED");
        fake.succeed(pi.id);
        const second = await call(A, { users: people, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
        assert.strictEqual(second.statusCode, 200, JSON.stringify(second.body));
        assert.deepStrictEqual(fake.calls.retrieve.map((r) => r.company_uuid), [A.uuid, A.uuid], "retrieved with the requesting company's Stripe keys");
        assert.deepStrictEqual(await state(A), { licenses: before.licenses + 1, users: before.users + 1, uses: before.uses + 1 });
        const [use] = await q("SELECT source FROM payment_intent_uses WHERE payment_intent_id = ?", [pi.id]);
        assert.strictEqual(use.source, "client_confirmed");
        // The same form a third time: nothing more.
        const again = await call(A, { users: people, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
        assert.notStrictEqual(again.statusCode, 200);
        const otherPeople = await call(A, { users: [person()], payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
        assert.strictEqual(otherPeople.statusCode, 409);
        assert.deepStrictEqual(await state(A), { licenses: before.licenses + 1, users: before.users + 1, uses: before.uses + 1 });
    });

    await test("client_secret instead of payment_intent_id is understood (and still verified)", async () => {
        const people = [person()];
        const pi = fake.put({ amount: PRICE_ONE, customer: A.cus, status: "succeeded", metadata: goodMeta(A, 1, people) });
        const before = await state(A);
        const res = await call(A, { users: people, payment: payment({ status: "confirmed", client_secret: `${pi.id}_secret_zzz` }) });
        assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
        assert.strictEqual((await state(A)).users, before.users + 1);
    });

    const refusedCase = async (label, piFields, wantCode, peopleFn) => {
        await test(label, async () => {
            const people = peopleFn ? peopleFn() : [person()];
            const pi = fake.put(Object.assign({ amount: PRICE_ONE, customer: A.cus, status: "succeeded", metadata: goodMeta(A, 1, people) }, piFields(people)));
            const before = await state(A);
            const res = await call(A, { users: people, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
            assert.strictEqual(res.statusCode, 402, JSON.stringify(res.body));
            assert.strictEqual(code(res), wantCode);
            assert.deepStrictEqual(await state(A), before);
        });
    };
    await refusedCase("client-confirmed PaymentIntent still processing -> 402", () => ({ status: "processing", amount_received: 0 }), "PAYMENT_NOT_COMPLETED");
    await refusedCase("client-confirmed PaymentIntent requires_action -> 402", () => ({ status: "requires_action", amount_received: 0 }), "PAYMENT_NOT_COMPLETED");
    await refusedCase("client-confirmed PaymentIntent requires_capture (authorised only) -> 402", () => ({ status: "requires_capture", amount_received: 0 }), "PAYMENT_NOT_COMPLETED");
    await refusedCase("amount lower than the server's price -> 402", () => ({ amount: 100, amount_received: 100 }), "AMOUNT_MISMATCH");
    await refusedCase("amount received short of the amount -> 402", () => ({ amount_received: PRICE_ONE - 1 }), "AMOUNT_MISMATCH");
    await refusedCase("currency mismatch (eur) -> 402", () => ({ currency: "eur" }), "CURRENCY_MISMATCH");
    await refusedCase("seat count mismatch (paid for 2, metadata says 2, asking 1) -> 402", (people) => ({ metadata: goodMeta(A, 2, people) }), "SEATS_MISMATCH");
    await refusedCase("another company's customer -> 402", (people) => ({ customer: B.cus, metadata: goodMeta(A, 1, people) }), "CUSTOMER_MISMATCH");
    await refusedCase("another company's PaymentIntent (metadata names company B) -> 402", (people) => ({ metadata: goodMeta(B, 1, people) }), "COMPANY_MISMATCH");
    await refusedCase("a PaymentIntent made for another purpose (buy_license) -> 402", (people) => ({ metadata: goodMeta(A, 1, people, { triggered_by: "buy_license" }) }), "PURPOSE_MISMATCH");
    await refusedCase("a different tax calculation -> 402", (people) => ({ metadata: goodMeta(A, 1, people, { tax_calculation_id: "taxcalc_other" }) }), "TAX_MISMATCH");
    await refusedCase("paid for different people (seat_order) -> 402", () => ({ metadata: goodMeta(A, 1, [{ email: "someone.else@example.com" }]) }), "ORDER_MISMATCH");

    await test("company B cannot use company A's succeeded PaymentIntent -> 402, B unchanged", async () => {
        const people = [person()];
        const pi = fake.put({ amount: PRICE_ONE, customer: A.cus, status: "succeeded", metadata: goodMeta(A, 1, people) });
        const before = await state(B);
        const res = await call(B, { users: people, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
        assert.strictEqual(res.statusCode, 402);
        assert.strictEqual(code(res), "CUSTOMER_MISMATCH");
        assert.deepStrictEqual(await state(B), before);
    });

    await test("a PaymentIntent created before this patch (no seat_order) that matches otherwise is accepted once", async () => {
        const people = [person()];
        const meta = goodMeta(A, 1, null);
        const pi = fake.put({ amount: PRICE_ONE, customer: A.cus, status: "succeeded", metadata: meta });
        const before = await state(A);
        const res = await call(A, { users: people, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
        assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
        assert.deepStrictEqual(await state(A), { licenses: before.licenses + 1, users: before.users + 1, uses: before.uses + 1 });
    });

    await test("two requests at once with the same succeeded PaymentIntent -> exactly one provisions", async () => {
        const peopleOne = [person("race")];
        const peopleTwo = [person("race")];
        const pi = fake.put({ amount: PRICE_ONE, customer: A.cus, status: "succeeded", metadata: goodMeta(A, 1, null) });
        const before = await state(A);
        const [r1, r2] = await Promise.all([
            call(A, { users: peopleOne, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) }),
            call(A, { users: peopleTwo, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) }),
        ]);
        const codes = [r1.statusCode, r2.statusCode].sort();
        assert.deepStrictEqual(codes, [200, 409], JSON.stringify([r1.body, r2.body]));
        assert.deepStrictEqual(await state(A), { licenses: before.licenses + 1, users: before.users + 1, uses: before.uses + 1 });
        assert.strictEqual(await openTrx(), 0);
    });

    await test("the Stripe webhook's add_member branches only write a Billing row (no people, no licences): client + webhook cannot double-provision", async () => {
        const fs = require("fs");
        const src = fs.readFileSync(path.join(DIST, "controllers/Stripe/PaymentController.js"), "utf8");
        const starts = [];
        let at = src.indexOf("triggered_by) === 'add_member'");
        while (at >= 0) { starts.push(at); at = src.indexOf("triggered_by) === 'add_member'", at + 1); }
        assert.ok(starts.length >= 2, "the webhook's add_member branches are where they were");
        for (const start of starts) {
            const next = src.indexOf("triggered_by) === '", start + 10);
            const branch = src.slice(start, next > 0 ? next : start + 4000);
            assert.ok(!/User_1\.default\.(bulkCreate|create)\(/.test(branch), "no user is created in the webhook's add_member branch");
            assert.ok(!/licenses:\s/.test(branch), "no licence count is changed in the webhook's add_member branch");
        }
    });

    await test("free seats: within the licences, no payment -> added as before, no Stripe call, licence count unchanged", async () => {
        fake.reset();
        const before = await state(F);
        const res = await call(F, { users: [person(), person()] });
        assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
        assert.strictEqual(fake.calls.create + fake.calls.retrieve.length, 0);
        assert.deepStrictEqual(await state(F), { licenses: before.licenses, users: before.users + 2, uses: before.uses });
    });

    await test("free seats with a stray payment.status -> still the free path, unchanged", async () => {
        fake.reset();
        const before = await state(F);
        const res = await call(F, { users: [person()], payment: payment({ status: "confirmed" }) });
        assert.strictEqual(res.statusCode, 200, JSON.stringify(res.body));
        assert.strictEqual(fake.calls.create + fake.calls.retrieve.length, 0);
        assert.deepStrictEqual(await state(F), { licenses: before.licenses, users: before.users + 1, uses: before.uses });
    });

    await test("no free seat and no payment -> refused as before (Payment is required)", async () => {
        const before = await state(A);
        const res = await call(A, { users: [person()] });
        assert.strictEqual(res.statusCode, 422);
        assert.match(res.body.message, /Payment is required/);
        assert.deepStrictEqual(await state(A), before);
    });

    await test("two free-seat requests at once for the last seat -> one added, the other 409 SEATS_CHANGED", async () => {
        const before = await state(G);
        assert.strictEqual(before.licenses - before.users, 1);
        const [r1, r2] = await Promise.all([call(G, { users: [person()] }), call(G, { users: [person()] })]);
        const codes = [r1.statusCode, r2.statusCode].sort();
        assert.deepStrictEqual(codes, [200, 409], JSON.stringify([r1.body, r2.body]));
        assert.strictEqual([r1, r2].find((r) => r.statusCode === 409).body.data.code, "SEATS_CHANGED");
        assert.deepStrictEqual(await state(G), { licenses: before.licenses, users: before.users + 1, uses: 0 });
    });

    await test("a failing write inside the transaction rolls back people, licences and the use record; a retry then works once", async () => {
        const people = [person()];
        const pi = fake.put({ amount: PRICE_ONE, customer: A.cus, status: "succeeded", metadata: goodMeta(A, 1, people) });
        const before = await state(A);
        const realUpdate = Company.update;
        Company.update = async function () { throw new Error("simulated failure after the people were inserted"); };
        let res;
        try {
            res = await call(A, { users: people, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
        }
        finally {
            Company.update = realUpdate;
        }
        assert.strictEqual(res.statusCode, 422);
        assert.deepStrictEqual(await state(A), before, "nothing of the failed attempt is left");
        assert.strictEqual(await openTrx(), 0);
        const retry = await call(A, { users: people, payment: payment({ status: "confirmed", payment_intent_id: pi.id }) });
        assert.strictEqual(retry.statusCode, 200, JSON.stringify(retry.body));
        assert.deepStrictEqual(await state(A), { licenses: before.licenses + 1, users: before.users + 1, uses: before.uses + 1 });
    });

    await test("the unique key itself refuses a second row for one PaymentIntent", async () => {
        const t = await sequelize.transaction();
        await seats.recordUse({ intentId: "pi_uniquecheck0001", company_uuid: A.uuid, seats: 1, amount: 1, currency: "usd", source: "server" }, t);
        await t.commit();
        const t2 = await sequelize.transaction();
        await assert.rejects(() => seats.recordUse({ intentId: "pi_uniquecheck0001", company_uuid: A.uuid, seats: 1, amount: 1, currency: "usd", source: "server" }, t2), (e) => e.seatsRefusal && e.status === 409);
        await t2.rollback();
        await exec("DELETE FROM payment_intent_uses WHERE payment_intent_id = 'pi_uniquecheck0001'");
    });

    await test("every refusal row in company_audit_logs carries ids and codes only", async () => {
        const rows = await q("SELECT summary, changes FROM company_audit_logs WHERE action = 'people.add.payment_refused'", []);
        assert.ok(rows.length >= 10, `expected refusal rows, found ${rows.length}`);
        for (const r of rows) {
            assert.ok(!/@/.test(`${r.summary} ${r.changes}`), "no e-mail address");
            const keys = Object.keys(JSON.parse(r.changes)).sort();
            assert.deepStrictEqual(keys, ["code", "payment_intent_id", "seats", "status"]);
        }
    });

    const passed = results.filter(([ok]) => ok).length;
    const failed = results.length - passed;
    console.log(`1..${results.length}`);
    console.log(`# pass ${passed}`);
    console.log(`# fail ${failed}`);
    await sequelize.close().catch(() => undefined);
    process.exit(failed ? 1 : 0);
})().catch((error) => {
    console.log(`not ok - the test run itself failed: ${error && error.stack}`);
    console.log("# pass 0");
    console.log("# fail 1");
    process.exit(1);
});
