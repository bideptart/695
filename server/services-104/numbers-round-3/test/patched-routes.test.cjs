/* Who may call what - the routers of the patched default-api, loaded from a
 * dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-routes.test.cjs
 *
 * Two readings of the same routers:
 *   1. what stands in front of each route (the middlewares are name tags), and
 *   2. the permission guard itself - default-api's own middlewares/
 *      PermissionGuard and helpers/permissionTree, the real ones - run for a
 *      person who holds the permission and one who does not. Who holds what is
 *      the stand-in (./world3.cjs: `world.permissions`; null is the account
 *      owner).
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const W = require("./world3.cjs");
const { world, reset, res, at, stub, asDefault, withEnv, COMPANY, ADMIN, COLLEAGUE } = W;

const anything = () => new Proxy(function () {}, { get: (_, name) => (name === "prototype" ? {} : Object.assign(() => {}, { method: String(name) })), construct: () => new Proxy({}, { get: (_, name) => Object.assign(() => {}, { method: String(name) }) }) });
const fresh = () => {
    for (const key of Object.keys(require.cache)) {
        if (key.startsWith(path.join(W.DIST, "routers")) || key.startsWith(path.join(W.DIST, "middlewares"))) delete require.cache[key];
    }
};
const tag = (name) => Object.assign(() => {}, { tag: name });
const common = () => {
    stub("middlewares/AuthMiddleware.js", asDefault(tag("auth")));
    stub("middlewares/validator.js", { validate: () => tag("validate"), validateQuery: () => tag("validate") });
    stub("middlewares/TelnyxWebhookAuth.js", asDefault(tag("signature")));
    stub("middlewares/RateLimit.js", { RateLimit: tag("rate") });
    stub("middlewares/SignupTokenAuth.js", { signupPurchaseAuth: tag("signup"), ownCompanyDidProcess: tag("own-company") });
    stub("middlewares/AuditTrail.js", { AuditTrail: () => (req, res, next) => next(), NUMBER_RULES: {}, NUMBER_RELEASE_RULES: {} });
    stub("middlewares/SecurityActionGuard.js", { createSecurityActionGuard: ({ ruleKey }) => tag(`velocity:${ruleKey}`), authenticatedUserScope: {} });
    stub("middlewares/PaymentAmountAlertGuard.js", { createPaymentAmountAlertGuard: () => tag("amount") });
    stub("helpers/responseHelper.js", { catchErrors: (fn) => tag(`handler:${(fn && fn.method) || "?"}`) });
    for (const rel of ["controllers/DID/DidwwController.js", "controllers/DID/DidController.js", "controllers/DID/DidwwControllerOwn.js", "controllers/FaxController.js", "controllers/CompanyAddonController.js", "controllers/PlanController.js", "controllers/Stripe/PaymentController.js"]) stub(rel, asDefault(anything()));
    stub("controllers/DID/DidInventoryController.js", asDefault(new Proxy({}, { get: (_, name) => Object.assign(() => {}, { method: String(name) }) })));
    /* Patches that went on after this round (14 Oct 2026): the Stripe
       test/live switch (MCM_STRIPE_MODES_V2) puts its own middleware in front
       of the payment webhook and hands /add-stripe-details to its controller;
       the organisation's fax settings (MCM_ORG_TELNYX_V1) hand
       /add-telnyx-details to theirs. Name tags here, as everything else - and
       only where the tree has the file. */
    try { stub("middlewares/stripeWebhookMode.js", asDefault(tag("stripe-mode"))); } catch (missing) { /* a tree without the Stripe switch */ }
    try { stub("controllers/Admin/StripeModesController.js", { StripeModesController: anything() }); } catch (missing) { /* the same */ }
    try { stub("controllers/Admin/OrgTelnyxController.js", { OrgTelnyxController: anything() }); } catch (missing) { /* a tree without the organisation's fax settings */ }
};
/* Whether a later patch has edited a router of this tree (its marker in the file). */
const later = (rel, marker) => require("node:fs").readFileSync(at(rel), "utf8").includes(marker);
/* The guards of helpers/exposureStore are the real ones. They carry no name
   tag, so they are named here by which of them they are; a retired route is
   named by what it answers (it reads nothing from the request). */
const exposureName = (handle) => {
    const store = require(at("helpers/exposureStore.js"));
    for (const [name, label] of [["sessionOrSignupToken", "session-or-signup"], ["ownCompanyOnly", "own-company"], ["ownCompanyWhenNamed", "own-company-when-named"]]) if (handle === store[name]) return label;
    if (handle.length === 2 && /status\(410\)/.test(String(handle))) {
        const out = res();
        handle({}, out);
        return `retired:${out.statusCode}:${out.body.message}`;
    }
    return "inline";
};
/* 1. the name tags */
const chains = (rel) => {
    fresh();
    common();
    stub("middlewares/PermissionGuard.js", { RequirePermission: (key, options) => tag(`perm:${key}${options && options.mode ? `:${options.mode}` : ""}`) });
    const router = require(at(rel)).default;
    const routes = {};
    for (const layer of router.stack) {
        if (!layer.route) continue;
        for (const method of Object.keys(layer.route.methods)) routes[`${method.toUpperCase()} ${layer.route.path}`] = layer.route.stack.map((s) => s.handle.tag || exposureName(s.handle));
    }
    return routes;
};
/* 2. the real guard in front of one route */
const guardOf = (rel, route) => {
    fresh();
    common();
    stub("services/AdminScopeService.js", asDefault({ decide: async () => ({ decision: { ok: true }, context: {} }) }));
    const router = require(at(rel)).default;
    const [method, routePath] = route.split(" ");
    const layer = router.stack.find((one) => one.route && one.route.path === routePath && one.route.methods[method.toLowerCase()]);
    const guards = layer.route.stack.map((s) => s.handle).filter((handle) => !handle.tag && exposureName(handle) === "inline");
    assert.equal(guards.length, 1, `${route}: one guard that is not a name tag`);
    return guards[0];
};
const through = async (guard, auth = {}) => {
    const out = res();
    let passed = false;
    const { warn } = console;
    console.warn = () => {};
    try { await guard({ auth: Object.assign({ company_uuid: COMPANY, uuid: COLLEAGUE }, auth), method: "POST", originalUrl: "/x", body: {}, params: {} }, out, () => { passed = true; }); } finally { console.warn = warn; }
    return { passed, out };
};
const cleanEnv = { NUMBER_RELEASE_PERMISSION_MODE: undefined, ADDON_PERMISSION_MODE: undefined, PLAN_CHANGE_PERMISSION_MODE: undefined, FAX_PERMISSION_MODE: undefined, PERMISSION_ENFORCE: "enforce" };

const RELEASE = "perm:virtual_numbers.action.release";
const CHANGE = "perm:billing.action.change_plan";

/* =============================================================================
 * A8. Releasing a number
 * ========================================================================== */

test("release, undo and release-forwarding stand behind the permission the role trees really carry", async () => {
    await withEnv(cleanEnv, async () => {
        const did = chains("routers/didRoute.js");
        assert.deepEqual(did["DELETE /delete-did/:did_number"], ["auth", RELEASE, "handler:deleteDIDNumber"]);
        assert.deepEqual(did["POST /undo-release/:uuid"], ["auth", RELEASE, "handler:undoRelease"]);
        assert.deepEqual(did["GET /release-forwarding/:did_number"], ["auth", RELEASE, "handler:releaseDid"]);
        const didw = chains("routers/didWRoute.js");
        assert.deepEqual(didw["DELETE /delete-did/:did_number"], ["auth", RELEASE, "handler:deleteDIDNumber"]);
        /* the key no tree has, in a mode that only logs, is gone from these routes */
        for (const routes of [did, didw]) {
            for (const chain of Object.values(routes)) assert.equal(chain.some((step) => /VIRTUAL_NUMBER\.action\.release/.test(step)), false);
        }
        /* reading what is waiting to be released needs a session only, as before */
        assert.deepEqual(did["GET /pending-release"], ["auth", "handler:pendingRelease"]);
    });
});

test("every other number route is as it was", async () => {
    await withEnv(cleanEnv, async () => {
        const did = chains("routers/didRoute.js");
        const shadow = (key) => `perm:virtual_numbers.access.VIRTUAL_NUMBER.action.${key}:report`;
        assert.deepEqual(did["POST /assign-did/:uuid"], ["auth", shadow("assign_number"), "handler:assignDid"]);
        assert.deepEqual(did["POST /remove-assign-did"], ["auth", shadow("assign_number"), "handler:removeAssignedDid"]);
        assert.deepEqual(did["POST /remove-forward-call-actions"], ["auth", shadow("remove_forwarding"), "handler:removeForwardCallAction"]);
        assert.deepEqual(did["POST /call-forwarding"], ["auth", shadow("set_forwarding"), "handler:callForwarding"]);
        assert.deepEqual(did["POST /user-assigned"], ["auth", "handler:getUserAssignedDid"]);
        assert.deepEqual(did["PATCH /:uuid"], ["auth", shadow("update_forwarding"), "handler:update"]);
        assert.equal(Object.keys(did).length, 40, "no number route was added or removed");
        const didw = chains("routers/didWRoute.js");
        assert.deepEqual(didw["POST /create-order"], ["auth", "handler:createOrder"]);
        assert.equal(Object.keys(didw).length, 22, "no route was added or removed there either");
    });
});

test("NEGATIVE CONTROL: somebody whose role cannot release is refused; somebody whose role can, and the account owner, are let through", async () => {
    await withEnv(cleanEnv, async () => {
        for (const [rel, route] of [["routers/didRoute.js", "DELETE /delete-did/:did_number"], ["routers/didRoute.js", "POST /undo-release/:uuid"], ["routers/didRoute.js", "GET /release-forwarding/:did_number"], ["routers/didWRoute.js", "DELETE /delete-did/:did_number"]]) {
            const guard = guardOf(rel, route);
            reset();
            /* a role with every other number permission, and not this one */
            world.permissions = ["virtual_numbers.action.view", "virtual_numbers.action.buy", "virtual_numbers.action.assign_number", "virtual_numbers.access.VIRTUAL_NUMBER.action.release"];
            const refused = await through(guard);
            assert.deepEqual([refused.passed, refused.out.statusCode, refused.out.body.permission], [false, 403, "virtual_numbers.action.release"], route);
            world.permissions = ["virtual_numbers.action.release"];
            assert.equal((await through(guard)).passed, true, route);
            world.permissions = null;   // the account owner
            assert.equal((await through(guard, { uuid: ADMIN })).passed, true, route);
            /* no session: refused before anything is looked up */
            const none = res();
            await guard({ auth: {}, method: "DELETE", originalUrl: "/x" }, none, () => { throw new Error("must not pass"); });
            assert.equal(none.statusCode, 401);
        }
    });
});

test("NEGATIVE CONTROL: if the role cannot be checked, release is refused - enforce is never quietly open", async () => {
    await withEnv(cleanEnv, async () => {
        const guard = guardOf("routers/didRoute.js", "DELETE /delete-did/:did_number");
        reset();
        world.permissionCheckFails = true;
        const { error } = console;
        console.error = () => {};
        let out;
        try { out = await through(guard); } finally { console.error = error; }
        assert.deepEqual([out.passed, out.out.statusCode], [false, 403]);
    });
});

test("the way out: NUMBER_RELEASE_PERMISSION_MODE=report turns these guards - and only these - back into log lines", async () => {
    await withEnv(Object.assign({}, cleanEnv, { NUMBER_RELEASE_PERMISSION_MODE: "report" }), async () => {
        const did = chains("routers/didRoute.js");
        assert.deepEqual(did["DELETE /delete-did/:did_number"], ["auth", `${RELEASE}:report`, "handler:deleteDIDNumber"]);
        assert.deepEqual(did["POST /undo-release/:uuid"], ["auth", `${RELEASE}:report`, "handler:undoRelease"]);
        assert.deepEqual(chains("routers/didWRoute.js")["DELETE /delete-did/:did_number"], ["auth", `${RELEASE}:report`, "handler:deleteDIDNumber"]);
        /* the fax and add-on guards do not follow it */
        assert.deepEqual(chains("routers/faxRoute.js")["POST /assign-line"], ["auth", "perm:virtual_numbers.action.buy", "perm:virtual_numbers.action.assign_number", "handler:assignFaxLine"]);
        assert.deepEqual(chains("routers/companyAddonRoute.js")["POST /buy"], ["auth", CHANGE, "handler:buy"]);
        const guard = guardOf("routers/didRoute.js", "DELETE /delete-did/:did_number");
        reset();
        world.permissions = [];
        assert.equal((await through(guard)).passed, true, "let through, and logged");
    });
    /* any other value is not the switch */
    for (const value of ["off", "enforce", "true", ""]) {
        await withEnv(Object.assign({}, cleanEnv, { NUMBER_RELEASE_PERMISSION_MODE: value }), async () => {
            assert.deepEqual(chains("routers/didRoute.js")["DELETE /delete-did/:did_number"], ["auth", RELEASE, "handler:deleteDIDNumber"], value);
        });
    }
});

/* =============================================================================
 * A8. Spending the company's money on an add-on
 * ========================================================================== */

test("buying an add-on and stopping one stand behind the billing permission; the catalogue, what is held and a quote need a session", async () => {
    await withEnv(cleanEnv, async () => {
        const routes = chains("routers/companyAddonRoute.js");
        assert.deepEqual(routes, {
            "GET /catalogue": ["auth", "handler:catalogue"],
            "POST /list": ["auth", "handler:list"],
            "POST /quote": ["auth", "handler:quote"],
            "POST /buy": ["auth", CHANGE, "handler:buy"],
            "POST /cancel": ["auth", CHANGE, "handler:cancel"],
        });
    });
});

test("NEGATIVE CONTROL: a member whose role cannot change what the company pays for cannot buy or stop an add-on", async () => {
    await withEnv(cleanEnv, async () => {
        for (const route of ["POST /buy", "POST /cancel"]) {
            const guard = guardOf("routers/companyAddonRoute.js", route);
            reset();
            world.permissions = ["billing.action.view", "billing.action.invoice_download", "virtual_numbers.action.buy"];
            const refused = await through(guard);
            assert.deepEqual([refused.passed, refused.out.statusCode, refused.out.body.permission], [false, 403, "billing.action.change_plan"], route);
            world.permissions = ["billing.action.change_plan"];
            assert.equal((await through(guard)).passed, true, route);
            world.permissions = null;
            assert.equal((await through(guard, { uuid: ADMIN })).passed, true, route);
        }
    });
});

test("the way out: ADDON_PERMISSION_MODE=report turns the two add-on guards - and only those - back into log lines", async () => {
    await withEnv(Object.assign({}, cleanEnv, { ADDON_PERMISSION_MODE: "report" }), async () => {
        const routes = chains("routers/companyAddonRoute.js");
        assert.deepEqual([routes["POST /buy"], routes["POST /cancel"]], [["auth", `${CHANGE}:report`, "handler:buy"], ["auth", `${CHANGE}:report`, "handler:cancel"]]);
        assert.deepEqual(chains("routers/didRoute.js")["DELETE /delete-did/:did_number"], ["auth", RELEASE, "handler:deleteDIDNumber"]);
        const guard = guardOf("routers/companyAddonRoute.js", "POST /buy");
        reset();
        world.permissions = [];
        assert.equal((await through(guard)).passed, true);
    });
});

/* =============================================================================
 * W1. Asking for the company's plan to change, or to stop
 * ========================================================================== */

test("asking for another plan at the next billing date, and withdrawing that, stand behind the billing permission; the plan list and a plan's details need no session at all", async () => {
    await withEnv(cleanEnv, async () => {
        const routes = chains("routers/planRoute.js");
        assert.deepEqual(routes["POST /change/request"], ["auth", CHANGE, "handler:changePlanRequest"]);
        assert.deepEqual(routes["GET /cancel/request/:uuid"], ["auth", CHANGE, "handler:cancelPlanRequest"]);
        /* what the pricing page reads is as it was: nobody is asked who they are */
        assert.deepEqual([routes["GET /list"], routes["GET /info/:plan_uuid"]], [["handler:list"], ["handler:info"]]);
        assert.equal(Object.keys(routes).length, 11, "no route was added or lost");
        assert.equal(Object.values(routes).filter((chain) => chain.includes(CHANGE)).length, 2, "and only these two ask for it");
    });
});

test("NEGATIVE CONTROL: a member whose role cannot change the plan cannot schedule the company's plan change or cancellation, nor withdraw one", async () => {
    await withEnv(cleanEnv, async () => {
        for (const route of ["POST /change/request", "GET /cancel/request/:uuid"]) {
            const guard = guardOf("routers/planRoute.js", route);
            reset();
            world.permissions = ["billing.action.view", "billing.action.invoice_download", "virtual_numbers.action.buy"];
            const refused = await through(guard);
            assert.deepEqual([refused.passed, refused.out.statusCode, refused.out.body.permission], [false, 403, "billing.action.change_plan"], route);
            world.permissions = ["billing.action.change_plan"];
            assert.equal((await through(guard)).passed, true, route);
            world.permissions = null;
            assert.equal((await through(guard, { uuid: ADMIN })).passed, true, route);
        }
    });
});

test("the way out: PLAN_CHANGE_PERMISSION_MODE=report turns the two plan guards - and only those - back into log lines", async () => {
    await withEnv(Object.assign({}, cleanEnv, { PLAN_CHANGE_PERMISSION_MODE: "report" }), async () => {
        const routes = chains("routers/planRoute.js");
        assert.deepEqual([routes["POST /change/request"], routes["GET /cancel/request/:uuid"]], [["auth", `${CHANGE}:report`, "handler:changePlanRequest"], ["auth", `${CHANGE}:report`, "handler:cancelPlanRequest"]]);
        assert.deepEqual(chains("routers/companyAddonRoute.js")["POST /buy"], ["auth", CHANGE, "handler:buy"], "the add-on guards are not loosened by it");
        const guard = guardOf("routers/planRoute.js", "POST /change/request");
        reset();
        world.permissions = [];
        assert.equal((await through(guard)).passed, true);
    });
    /* and the add-on way out does not loosen the plan guards */
    await withEnv(Object.assign({}, cleanEnv, { ADDON_PERMISSION_MODE: "report" }), async () => {
        assert.deepEqual(chains("routers/planRoute.js")["POST /change/request"], ["auth", CHANGE, "handler:changePlanRequest"]);
    });
});

/* =============================================================================
 * C. The fax history route
 * ========================================================================== */

test("the fax history needs a session and nothing more at the door: the controller decides whose lines are shown", async () => {
    await withEnv(cleanEnv, async () => {
        const routes = chains("routers/faxRoute.js");
        assert.deepEqual(routes["POST /ledger"], ["auth", "handler:faxLedger"]);
        assert.deepEqual(routes["POST /usage"], ["auth", "handler:faxUsage"]);
        assert.equal(Object.keys(routes).length, 15, "one route was added, and it is this one");
    });
});

/* =============================================================================
 * H1. The carrier's routes answer through one wrapper
 * ========================================================================== */

test("the fax webhooks stand behind the signature check and answer through the wrapper - not through the usual error wrapper, which would send an error's sentence", async () => {
    await withEnv(cleanEnv, async () => {
        const routes = chains("routers/faxRoute.js");
        /* "inline": a handler that is not one of the name tags - helpers/numbersRound3.carrierWebhook */
        assert.deepEqual(routes["POST /webhook/inbound"], ["signature", "inline"]);
        assert.deepEqual(routes["POST /webhook/failover"], ["signature", "inline"]);
        const src = require("node:fs").readFileSync(at("routers/faxRoute.js"), "utf8");
        assert.equal((src.match(/carrierWebhook\(fax\.(handleInboundFaxWebhook|handleFaxFailoverWebhook), "(inbound|failover)"\)/g) || []).length, 2);
        assert.equal(/catchErrors\)\(fax\.handle(Inbound|FaxFailover)/.test(src), false);
        const legacy = require("node:fs").readFileSync(at("routers/smsV1Route.js"), "utf8");
        assert.equal((legacy.match(/smsV1Route\.post\(`\/webhook\/fax(-failover)?`, legacyFaxWebhookAuth, require\("\.\.\/helpers\/numbersRound3"\)\.carrierWebhook\(require\("\.\.\/helpers\/numbersRound3Store"\)\.keepLegacyFaxEvent, "legacy-fax(-failover)?"\)\);/g) || []).length, 2);
        assert.equal(/catchErrors\)\(webhookFax/.test(legacy), false, "no route sends a posted event back any more");
    });
});

test("NEGATIVE CONTROL: the route itself, run - whatever the controller behind it tries to send, the carrier gets { success: true }", async () => {
    await withEnv(cleanEnv, async () => {
        fresh();
        common();
        stub("middlewares/PermissionGuard.js", { RequirePermission: () => tag("perm") });
        /* a controller that answers the way the old one did, and one that throws */
        let mode = "leak";
        stub("controllers/FaxController.js", asDefault(class {
            constructor() {
                return new Proxy({}, { get: () => async (request, response) => {
                    if (mode === "throw") throw Object.assign(new Error("DID details not found."), { statusCode: 404 });
                    return response.status(200).send({ success: true, data: { message: "FAX", getResponseData: { sender_user_uuid: ADMIN, sender_company_uuid: COMPANY, sender_full_name: "Ada Admin" } } });
                } });
            }
        }));
        const router = require(at("routers/faxRoute.js")).default;
        for (const routePath of ["/webhook/inbound", "/webhook/failover"]) {
            const layer = router.stack.find((one) => one.route && one.route.path === routePath);
            const handle = layer.route.stack[layer.route.stack.length - 1].handle;
            for (mode of ["leak", "throw"]) {
                const out = res();
                const { error } = console;
                console.error = () => {};
                try { await handle({ body: {}, headers: {} }, out); } finally { console.error = error; }
                assert.deepEqual([out.statusCode, JSON.stringify(out.body)], [200, '{"success":true}'], `${routePath} ${mode}`);
            }
        }
    });
});

/* =============================================================================
 * S4, S5, SR1. Routes with no sign-in, routes that order with no payment, a
 * row changed by its id alone
 * ========================================================================== */

const RETIRED = "retired:410:This route has been retired.";
const BUY_INSTEAD = `${RETIRED} Numbers are bought with POST /api/didw/create-order.`;

test("S4: the routes that answered the carrier account's whole number list to anybody are retired", async () => {
    await withEnv(cleanEnv, async () => {
        const did = chains("routers/didRoute.js");
        const didw = chains("routers/didWRoute.js");
        assert.deepEqual([did["GET /list"], did["GET /owned-list"], didw["POST /list"], didw["GET /owned-list"]], [[RETIRED], [RETIRED], [RETIRED], [RETIRED]]);
    });
});

test("S4, S5: the routes that ordered a number with no payment - or with no sign-in at all - are retired", async () => {
    await withEnv(cleanEnv, async () => {
        const did = chains("routers/didRoute.js");
        const didw = chains("routers/didWRoute.js");
        assert.deepEqual(didw["POST /order"], [BUY_INSTEAD]);
        assert.deepEqual(did["POST /create-order"], ["auth", BUY_INSTEAD]);
        assert.deepEqual(did["POST /complete-did-process"], ["rate", "auth", `${RETIRED} A number is ordered when its payment is confirmed; nothing more needs to be sent.`]);
        /* NEGATIVE CONTROL: no handler stands behind any of them any more */
        for (const chain of [didw["POST /order"], did["POST /create-order"], did["POST /complete-did-process"], did["GET /list"]]) assert.equal(chain.some((step) => step.startsWith("handler:")), false);
        /* the route numbers ARE bought by is as it was */
        assert.deepEqual(didw["POST /create-order"], ["auth", "handler:createOrder"]);
    });
});

test("S4: holding, letting go of and claiming a number on the shelf, and reserving one at the carrier, need a session or the sign-up's token", async () => {
    await withEnv(cleanEnv, async () => {
        const did = chains("routers/didRoute.js");
        const didw = chains("routers/didWRoute.js");
        assert.deepEqual(did["POST /inventory/hold"], ["rate", "session-or-signup", "handler:hold"]);
        assert.deepEqual(did["POST /inventory/release"], ["session-or-signup", "handler:release"]);
        assert.deepEqual(did["POST /inventory/claim"], ["rate", "session-or-signup", "own-company", "handler:claim"], "and a number is claimed for the caller's own company");
        assert.deepEqual(didw["POST /reservation/general"], ["session-or-signup", "handler:reservation"]);
        assert.deepEqual(didw["POST /reservation/quantity"], ["session-or-signup", "handler:reservationQuantity"]);
        /* what somebody choosing a number reads before they have an account is as it was */
        assert.deepEqual([did["GET /inventory/options"], did["GET /inventory/available"], didw["POST /available"], didw["GET /country-list"]], [["handler:options"], ["handler:available"], ["handler:AvailableDidNumbers"], ["handler:countryList"]]);
        /* the carrier's callback has no sign-in - it cannot have one; what it may do is the handler's (patched-exposure) */
        assert.deepEqual(didw["POST /callback"], ["handler:callBack"]);
    });
});

test("S4: a tax quote that names a company must prove whose it is; the contact form is rate-limited", async () => {
    await withEnv(cleanEnv, async () => {
        const routes = chains("routers/planRoute.js");
        assert.deepEqual(routes["POST /calculate-tax"], ["own-company-when-named", "handler:calculatePlanTax"]);
        assert.deepEqual(routes["POST /customize-plan"], ["rate", "handler:customizePlan"]);
    });
});

test("SR1: GET /api/numbers/release/:uuid is retired; the numbers list is as it was", async () => {
    await withEnv(cleanEnv, async () => {
        const routes = chains("routers/numberRoute.js");
        assert.deepEqual(routes, {
            "POST /list": ["auth", "handler:list"],
            "GET /release/:uuid": ["auth", `${RETIRED} Call handling is taken off a number with POST /api/did/remove-forward-call-actions.`],
        });
    });
});

test("SR1: paying to change the plan, and ending a trial, are for the caller's own company; changing the plan by paying asks for the plan-change permission", async () => {
    await withEnv(cleanEnv, async () => {
        const routes = chains("routers/paymentRoute.js");
        assert.deepEqual(routes["POST /charge"], ["auth", "own-company", CHANGE, "velocity:payment_action_velocity", "handler:charge"]);
        assert.deepEqual(routes["POST /upgrade-trial-plan"], ["auth", "own-company", "velocity:renewal_action_velocity", "handler:upgradeTrialPlan"]);
        /* the rest are as they were */
        assert.deepEqual(routes["POST /plan-renew"], ["auth", "velocity:renewal_action_velocity", "validate", "handler:renewPlanPayment"]);
        assert.deepEqual(routes["POST /add-fundV2"], ["auth", "velocity:payment_action_velocity", "amount", "handler:addFundV2"]);
        /* the Stripe switch (14 Oct) reads the event's own mode before the handler */
        assert.deepEqual(routes["POST /webhook/payment-status"], later("routers/paymentRoute.js", "MCM_STRIPE_MODES_V2") ? ["stripe-mode", "handler:paymentStatusWebhook"] : ["handler:paymentStatusWebhook"]);
        assert.deepEqual(routes["POST /initial-plan-payment"], ["rate", "handler:initialPlanPayment"]);
        assert.equal(Object.keys(routes).length, 6, "no route was added or lost");
    });
    await withEnv(Object.assign({}, cleanEnv, { PLAN_CHANGE_PERMISSION_MODE: "report" }), async () => {
        assert.deepEqual(chains("routers/paymentRoute.js")["POST /charge"], ["auth", "own-company", `${CHANGE}:report`, "velocity:payment_action_velocity", "handler:charge"], "the same way out as the plan routes");
    });
});

test("NEGATIVE CONTROL: a member whose role cannot change the plan cannot change it by paying for it either", async () => {
    await withEnv(cleanEnv, async () => {
        const guard = guardOf("routers/paymentRoute.js", "POST /charge");
        reset();
        world.permissions = ["billing.action.view", "billing.action.invoice_download"];
        const refused = await through(guard);
        assert.deepEqual([refused.passed, refused.out.statusCode, refused.out.body.permission], [false, 403, "billing.action.change_plan"]);
        world.permissions = ["billing.action.change_plan"];
        assert.equal((await through(guard)).passed, true);
        world.permissions = null;
        assert.equal((await through(guard, { uuid: ADMIN })).passed, true);
    });
});

/* =============================================================================
 * Z2. The six back-office routers that are mounted with no guard AT THE MOUNT
 * (/api/admin/company, /campaign, /organisation, /ai, /alerts, /otp): every
 * route under them carries the administrator's guard itself - bar one, which
 * is the public branding of a domain and is read before anybody has signed in.
 * ========================================================================== */

const adminChains = (rel) => {
    fresh();
    common();
    stub("middlewares/AdminMiddleware.js", asDefault(tag("admin")));
    stub("middlewares/upload.js", { upload: { single: () => tag("upload") } });
    /* the validators these routers load read two lists off the rate model's file */
    Object.assign(require(at("models/Admin/SmsRate.js")), { types: ["Mobile", "Landline"], services: ["CALL", "BUNDLE", "DID", "SMS", "FAX", "MMS"] });
    for (const name of ["CompanyController", "TenantController", "CampaignController", "OrganisationController", "AiController", "AlertController", "OtpController", "SiteController"]) {
        try { stub(`controllers/Admin/${name}.js`, asDefault(anything())); } catch (missing) { /* not every tree has every one */ }
    }
    /* routers/Admin/organisationRoute makes its upload directory, under the
       working directory, when it is loaded. Not from a test. */
    const fs = require("node:fs");
    const { existsSync } = fs;
    fs.existsSync = () => true;
    let router;
    try { router = require(at(rel)).default; } finally { fs.existsSync = existsSync; }
    const routes = {};
    for (const layer of router.stack) {
        if (layer.route) {
            for (const method of Object.keys(layer.route.methods)) routes[`${method.toUpperCase()} ${layer.route.path}`] = layer.route.stack.map((s) => s.handle.tag || "inline");
        } else {
            /* a router mounted inside this one: what stands in front of it */
            routes["USE (nested router)"] = (routes["USE (nested router)"] || []).concat(layer.handle.tag || "router");
        }
    }
    return routes;
};
const guardedByAdmin = (chain) => { const at = chain.indexOf("admin"); const handler = chain.findIndex((step) => step.startsWith("handler:") || step === "router" || step === "upload" || step === "inline"); return at >= 0 && (handler < 0 || at < handler); };

test("Z2: the back-office index - which mounts carry the administrator's guard, and which leave it to their routes", () => {
    const src = require("node:fs").readFileSync(at("routers/Admin/index.js"), "utf8");
    const mounts = [...src.matchAll(/adminRoute\.use\("([^"]+)", (AdminMiddleware_1\.default, )?\w+\.default\);/g)].map((found) => [found[1], Boolean(found[2])]);
    assert.deepEqual(mounts.filter(([, guarded]) => !guarded).map(([mount]) => mount), ["/company", "/campaign", "/organisation", "/ai", "/alerts", "/otp"], "these six, and no seventh");
    assert.equal(mounts.filter(([, guarded]) => guarded).length >= 14, true, "the rest are guarded where they are mounted");
});

test("Z2: every route under the six mounts carries the administrator's guard itself, before its handler - the full table", async () => {
    await withEnv(cleanEnv, async () => {
        const table = {};
        for (const name of ["company", "campaign", "organisation", "ai", "alert", "otp"]) table[name] = adminChains(`routers/Admin/${name}Route.js`);
        const A = "admin";
        const V = "validate";
        assert.deepEqual(table.company, {
            "POST /list": [A, "handler:list"], "POST /billing": [A, V, "handler:billingList"], "GET /info/:uuid": [A, "handler:info"], "POST /upsert": [A, "handler:upsert"],
            "POST /member/list": [A, V, "handler:memberList"], "POST /call-history/": [A, "handler:list"], "POST /settings": [A, "handler:companySettings"], "POST /action": [A, "handler:action"],
            "POST /plan-update": [A, "handler:planUpdate"], "POST /create": [A, "handler:create"], "POST /verify-payment": [A, "handler:verifyPayment"], "GET /list-sms": [A, "handler:listSms"],
            "GET /list-video": [A, "handler:listVideo"], "GET /list-tenant": [A, "handler:listTenant"], "USE (nested router)": [A, "router"],
        });
        assert.deepEqual(table.campaign, {
            "POST /dnc/upload": [A, "upload", "handler:uploadDnc"], "POST /dnc/add": [A, "handler:addNumberToDnc"], "POST /dnc/list": [A, "handler:dncNumberList"], "DELETE /dnc/remove": [A, "handler:removeDnc"],
        });
        const details = (name) => [V, A, `handler:${name}`];
        /* Two later patches (14 Oct) put the guard FIRST on the routes they took over, and the fax settings added two */
        const stripeModes = later("routers/Admin/organisationRoute.js", "MCM_STRIPE_MODES_V2");
        const orgTelnyx = later("routers/Admin/organisationRoute.js", "MCM_ORG_TELNYX_V1");
        assert.deepEqual(table.organisation, Object.assign({
            "POST /list": details("listAllOrganisations"), "POST /add-domain-source": details("addDomainAndSourceName"), "PUT /update-domain-source/:uuid": details("updateDomainAndSourceName"),
            "GET /get/:uuid": [A, "handler:getOrganisation"], "PUT /update/:uuid": [A, "inline", V, "handler:updateOrganisation"], "PUT /add-email-preferences/:uuid": [A, "inline", V, "handler:addEmailPreferences"],
            "POST /toggle-status": details("toggleOrganisationStatus"),
            /* THE ONE PUBLIC ROUTE: the branding of a domain, read by the sign-in page */
            "POST /get-meta-data": [V, "handler:getMetaData"],
            "POST /add-stripe-details": details("addStripeDetails"), "POST /add-ai-details": details("addAIDetails"), "POST /add-omni-details": details("addOmniDetails"), "POST /add-google-details": details("addGoogleDetails"),
            "POST /add-azure-details": details("addAzureDetails"), "POST /add-telnyx-details": details("addTelnyxDetails"), "POST /add-hubspot-details": details("addHubspotDetails"), "POST /add-zoho-details": details("addZohoDetails"),
            "POST /add-monday-details": details("addMondayDetails"), "POST /add-pipedrive-details": details("addPipedriveDetails"), "POST /add-zenddesk-details": details("addZenddeskDetails"), "POST /add-salesforce-details": details("addSalesforceDetails"),
        }, stripeModes ? { "POST /add-stripe-details": [A, V, "handler:legacyStripeDetails"] } : {},
        orgTelnyx ? { "POST /add-telnyx-details": [A, V, "handler:save"], "POST /telnyx-status": [A, V, "handler:status"], "POST /telnyx-check": [A, V, "handler:check"] } : {}));
        assert.deepEqual(table.ai, {
            "POST /active-agents-list": details("getActiveAgents"), "POST /company-usages": [A, "handler:getAiUsages"], "POST /update-welcome-greeting": details("updateWelcomeGreeting"), "POST /update-voice-prompt": details("updateVoicePrompt"),
            "POST /update-chat-prompt": details("updateChatPrompt"), "POST /voice-list": details("aiVoiceList"), "POST /voice-preview": details("aiVoicePreview"), "POST /voice-enabled": details("aiVoiceEnabled"),
        });
        assert.deepEqual(table.alert, {
            "GET /recipients": [A, "handler:recipients"], "PUT /recipients": [A, V, "handler:saveRecipients"], "GET /rules": [A, "handler:rules"], "PUT /rules": [A, V, "handler:saveRules"], "POST /list": [A, "handler:list"],
            "GET /:uuid": [A, "handler:detail"], "POST /:uuid/acknowledge": [A, "handler:acknowledge"], "POST /:uuid/resolve": [A, "handler:resolve"], "POST /:uuid/release-block": [A, "handler:releaseBlock"],
        });
        assert.deepEqual(table.otp, {
            "GET /countries": [A, "handler:countries"], "PUT /countries": [A, V, "handler:saveCountries"], "GET /master": [A, "handler:masterOtp"], "PUT /master": ["rate", A, "handler:saveMasterOtp"],
            "GET /portal-access": [A, "handler:portalAccess"], "PUT /portal-access": ["rate", A, "handler:savePortalAccess"],
        });
        /* NEGATIVE CONTROL: said once more as a rule, so that a route added without the guard fails here whatever it is called */
        const unguarded = [];
        for (const [name, routes] of Object.entries(table)) for (const [route, chain] of Object.entries(routes)) if (!guardedByAdmin(chain)) unguarded.push(`${name}: ${route}`);
        assert.deepEqual(unguarded, ["organisation: POST /get-meta-data"]);
    });
});

test("Z2: the one public route answers a domain's branding and nothing else - no key, no secret, no company's data", () => {
    const src = require("node:fs").readFileSync(at("controllers/Admin/OrganisationController.js"), "utf8");
    const columns = JSON.parse(`[${/const ORGANISATION_METADATA_ATTRIBUTES = \[([^\]]+)\]/.exec(src)[1].replace(/,\s*$/, "")}]`);
    assert.deepEqual(columns.filter((column) => /secret|password|token|api_key|private|client_id|webhook|account|sid\b/i.test(column)), []);
    /* the one key in it is the payments provider's PUBLISHABLE key - the one a browser is given */
    assert.deepEqual(columns.filter((column) => /key/i.test(column)), ["stripe_publish_key"]);
    assert.equal(/attributes: \[\.\.\.ORGANISATION_METADATA_ATTRIBUTES\]/.test(src.split("this.getOrganisationMetaDataFromDb = ")[1].split("this.sendDuplicateFieldError")[0]), true, "and the query selects exactly those columns");
});

test("Z2: the administrator's guard itself - no session 401, a tenant's session 401, an administrator through", async () => {
    fresh();
    const jwt = require(require.resolve("jsonwebtoken", { paths: [W.DIST] }));
    const SECRET = "made-up-signing-secret-for-this-test";
    const STAFF = "a0000000-0000-4000-8000-0000000000ad";
    stub("models/Admin/Admin.js", asDefault({ findOne: async ({ where }) => (where.uuid === STAFF ? { uuid: STAFF, toJSON: () => ({ uuid: STAFF }) } : null) }));
    delete require.cache[require.resolve(at("middlewares/AdminMiddleware.js"))];
    const guard = require(at("middlewares/AdminMiddleware.js")).default;
    const run = async (authorization) => {
        const out = res();
        let passed = false;
        await guard({ headers: authorization === undefined ? {} : { authorization } }, out, () => { passed = true; });
        for (let i = 0; i < 20 && !passed && out.statusCode === 200; i += 1) await new Promise((resolve) => setImmediate(resolve));
        return { passed, status: passed ? "through" : out.statusCode };
    };
    await withEnv({ JWT_SECRET: SECRET }, async () => {
        assert.deepEqual(await run(undefined), { passed: false, status: 401 }, "no session");
        assert.deepEqual(await run("Bearer"), { passed: false, status: 401 });
        assert.deepEqual(await run("Bearer not-a-token"), { passed: false, status: 401 });
        /* a tenant's session: signed by this very server, for a person who is not staff - an account owner included */
        assert.deepEqual(await run(`Bearer ${jwt.sign({ uuid: ADMIN, company_uuid: COMPANY, role: "ADMIN" }, SECRET)}`), { passed: false, status: 401 }, "NEGATIVE CONTROL: a tenant's session is not an administrator's");
        assert.deepEqual(await run(`Bearer ${jwt.sign({ uuid: COLLEAGUE, company_uuid: COMPANY, purpose: "signup" }, SECRET)}`), { passed: false, status: 401 }, "nor is the sign-up's token");
        /* a token that names a member of staff but was not signed by this server */
        assert.deepEqual(await run(`Bearer ${jwt.sign({ uuid: STAFF }, "another-secret")}`), { passed: false, status: 401 });
        assert.deepEqual(await run(`Bearer ${jwt.sign({ uuid: STAFF }, SECRET)}`), { passed: true, status: "through" }, "an administrator's session goes through");
    });
});
