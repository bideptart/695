/* Who may call what - the routers of the patched default-api, loaded from a
 * dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-routes.test.cjs
 *
 * Two readings of the same four routers:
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
    stub("middlewares/AuditTrail.js", { AuditTrail: () => (req, res, next) => next(), NUMBER_RULES: {} });
    stub("helpers/responseHelper.js", { catchErrors: (fn) => tag(`handler:${(fn && fn.method) || "?"}`) });
    for (const rel of ["controllers/DID/DidwwController.js", "controllers/DID/DidController.js", "controllers/DID/DidwwControllerOwn.js", "controllers/FaxController.js", "controllers/CompanyAddonController.js", "controllers/PlanController.js"]) stub(rel, asDefault(anything()));
    stub("controllers/DID/DidInventoryController.js", asDefault(new Proxy({}, { get: (_, name) => Object.assign(() => {}, { method: String(name) }) })));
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
        for (const method of Object.keys(layer.route.methods)) routes[`${method.toUpperCase()} ${layer.route.path}`] = layer.route.stack.map((s) => s.handle.tag || "inline");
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
    const guards = layer.route.stack.map((s) => s.handle).filter((handle) => !handle.tag);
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
        assert.deepEqual(did["POST /create-order"], ["auth", shadow("buy"), "handler:createOrder"]);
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
