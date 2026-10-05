/* Closing data exposure - on the patched default-api files, loaded from a
 * dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-exposure.test.cjs
 *
 * The handlers, the guards and the helpers are the real ones. The database,
 * the carrier, the media service and the payments provider are stand-ins
 * (../../plan-wiring/test/worldp.cjs and what is added below); where a test
 * says what a statement's TEXT is, the text is made by the server's own
 * query generator - with no database behind it. Every id, number and "secret"
 * below is made up for this file.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");

/* controllers/AuthController asks for a library that is installed beside the
   live dist, not beside a copy of it. Nothing here signs in with Google. */
{
    const load = Module._load;
    Module._load = function (request, parent, isMain) {
        if (request === "google-auth-library") return { OAuth2Client: class OAuth2Client {} };
        return load.call(this, request, parent, isMain);
    };
}

const W = require("../../plan-wiring/test/worldp.cjs");
const { world, reset, res, at, stub, asDefault, withEnv, numberRow, allLines, fits, Op, COMPANY, OTHER_COMPANY, ADMIN, COLLEAGUE, STRANGER, PLAN } = W;

/* The real file, whatever stand-in the world put in its place. */
const real = (rel) => { delete require.cache[require.resolve(at(rel))]; return require(at(rel)); };
const model = (rel) => require(at(rel)).default;
const exposure = require(at("helpers/exposure.js"));
const exposureStore = require(at("helpers/exposureStore.js"));

/* The server's own way of writing a statement, with no database behind it. */
const { Sequelize } = require(require.resolve("sequelize", { paths: [W.DIST] }));
const generator = new Sequelize("nowhere", "nobody", "nothing", { dialect: "mysql", logging: false }).getQueryInterface().queryGenerator;
const mysqlQuery = require(require.resolve("sequelize/lib/dialects/mysql/query", { paths: [W.DIST] }));

const admin = (extra = {}) => Object.assign({ uuid: ADMIN, company_uuid: COMPANY, role: "ADMIN", db_name: "mcm_test", email: "ada@example.com", first_name: "Ada", last_name: "Admin" }, extra);
const stranger = (extra = {}) => Object.assign({ uuid: STRANGER, company_uuid: OTHER_COMPANY, role: "ADMIN", db_name: "mcm_other", email: "sam@other.example.com" }, extra);
const message = (out) => (out.body && (out.body.message || (out.body.error && out.body.error.message) || (out.body.data && out.body.data.message))) || out.body;
/* A guard, run: did it let the request through, and what did it answer. */
const through = async (guard, request) => {
    const out = res();
    let passed = false;
    await guard(request, out, () => { passed = true; });
    return { passed, out };
};

/* =============================================================================
 * S2. The internal code is read from the header, never from the address
 * ========================================================================== */

const INTERNAL = "made-up-internal-secret-9Qz";
const barrier = () => real("middlewares/SecurityAlertBarrier.js").default;
const outside = (extra = {}) => Object.assign({ ip: "203.0.113.9", headers: {}, query: {}, body: {} }, extra);

test("S2: an internal call from outside the private network passes with the code in the header", async () => {
    await withEnv({ PRIVATE_CALL_SECRET: INTERNAL }, async () => {
        const { passed } = await through(barrier(), outside({ headers: { "x-secure-code": INTERNAL } }));
        assert.equal(passed, true);
    });
});

test("S2: the same code in the ADDRESS is not accepted - an address is what logs and proxies keep", async () => {
    await withEnv({ PRIVATE_CALL_SECRET: INTERNAL }, async () => {
        const { passed, out } = await through(barrier(), outside({ query: { securityCode: INTERNAL } }));
        assert.equal(passed, false);
        assert.equal(out.statusCode, 403);
        /* NEGATIVE CONTROL: the code itself is right - in the header it passes (the test above) */
        assert.equal((await through(barrier(), outside({ headers: { "x-secure-code": "wrong" }, query: { securityCode: INTERNAL } }))).passed, false);
    });
});

test("S2: a wrong code, no code, or no secret configured is refused from outside; the private network passes as before", async () => {
    await withEnv({ PRIVATE_CALL_SECRET: INTERNAL }, async () => {
        assert.equal((await through(barrier(), outside({ headers: { "x-secure-code": "wrong" } }))).passed, false);
        assert.equal((await through(barrier(), outside())).passed, false);
        assert.equal((await through(barrier(), outside({ ip: "10.0.0.7" }))).passed, true);
    });
    await withEnv({ PRIVATE_CALL_SECRET: undefined }, async () => {
        assert.equal((await through(barrier(), outside({ headers: { "x-secure-code": "" } }))).passed, false);
    });
});

/* =============================================================================
 * S3 / SR3. Signing out ends the caller's OWN sessions - all three kinds
 * ========================================================================== */

/* device_securities: one row a signed-in device. */
const sessions = [];
const sessionRows = (where = {}) => sessions.filter((row) => Reflect.ownKeys(where).every((column) => {
    const wanted = where[column];
    if (wanted && typeof wanted === "object" && !Array.isArray(wanted) && Object.getOwnPropertySymbols(wanted).includes(Op.notIn)) return !wanted[Op.notIn].includes(row[column]);
    return fits(row[column], wanted);
}));
const signOutWorld = () => {
    sessions.length = 0;
    sessions.push(
        { uuid: "s-mine-1", user_uuid: ADMIN, token: "token-mine-1" }, { uuid: "s-mine-2", user_uuid: ADMIN, token: "token-mine-2" },
        { uuid: "s-colleague-1", user_uuid: COLLEAGUE, token: "token-colleague-1" }, { uuid: "s-stranger-1", user_uuid: STRANGER, token: "token-stranger-1" },
    );
    const published = [];
    stub("models/DeviceSecurityModel.js", asDefault({
        findAll: async ({ where }) => sessionRows(where).map((row) => Object.assign({}, row)),
        count: async ({ where }) => sessionRows(where).length,
        destroy: async ({ where }) => { const gone = sessionRows(where); for (const row of gone) sessions.splice(sessions.indexOf(row), 1); return gone.length; },
    }));
    stub("models/QueueAgentModel.js", asDefault({ updateMany: async () => ({}) }));
    stub("services/SocketApiService.js", { SocketApiService: { callSocketApi: async (name, method, rows) => { published.push(rows.map((row) => row.uuid)); } } });
    W.CommonHelper.encrypt = async (value) => `enc:${value}`;
    const AuthController = real("controllers/AuthController.js").default;
    const controller = new AuthController();
    const logout = (auth, body) => { const out = res(); return Promise.resolve(controller.logout({ auth, body, headers: {} }, out)).then(() => out); };
    return { logout, published, left: () => sessions.map((row) => row.uuid) };
};
const mine = () => admin({ token: "token-mine-1" });

test("S3: `all` - the caller's own sessions are ended, and only those", async () => {
    const { logout, left } = signOutWorld();
    const out = await logout(mine(), { type: "all", user_uuid: ADMIN });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(left(), ["s-colleague-1", "s-stranger-1"]);
});

test("S3: `all` naming a colleague, or somebody in another company, is refused and nothing is ended", async () => {
    for (const named of [COLLEAGUE, STRANGER]) {
        const { logout, left, published } = signOutWorld();
        const out = await logout(mine(), { type: "all", user_uuid: named });
        assert.equal(out.statusCode, 403);
        assert.deepEqual(out.body, { success: false, message: "You can only sign out your own sessions." });
        assert.equal(left().length, 4, "NEGATIVE CONTROL: every session is still there");
        assert.deepEqual(published, []);
    }
});

test("S3: `single` - one of the caller's own sessions is ended; somebody else's session id does nothing", async () => {
    const own = signOutWorld();
    assert.equal((await own.logout(mine(), { type: "single", user_uuid: ADMIN, device_securities: ["s-mine-2"] })).statusCode, 200);
    assert.deepEqual(own.left(), ["s-mine-1", "s-colleague-1", "s-stranger-1"]);
    /* the caller's name with a colleague's session id: the session is not the caller's, so it stays */
    const theirs = signOutWorld();
    assert.equal((await theirs.logout(mine(), { type: "single", user_uuid: ADMIN, device_securities: ["s-colleague-1", "s-stranger-1"] })).statusCode, 200);
    assert.equal(theirs.left().length, 4);
    /* a colleague's name with the colleague's session id: refused */
    const named = signOutWorld();
    const out = await named.logout(mine(), { type: "single", user_uuid: COLLEAGUE, device_securities: ["s-colleague-1"] });
    assert.equal(out.statusCode, 403);
    assert.equal(named.left().length, 4);
});

test("S3: `except_himself` - the caller's OTHER sessions are ended; naming somebody else is refused", async () => {
    const own = signOutWorld();
    assert.equal((await own.logout(mine(), { type: "except_himself", user_uuid: ADMIN })).statusCode, 200);
    assert.deepEqual(own.left(), ["s-mine-1", "s-colleague-1", "s-stranger-1"]);
    for (const named of [COLLEAGUE, STRANGER]) {
        const other = signOutWorld();
        const out = await other.logout(mine(), { type: "except_himself", user_uuid: named });
        assert.equal(out.statusCode, 403);
        assert.equal(other.left().length, 4, "NEGATIVE CONTROL: the named person's sessions - every one of them was 'another session' to the caller's token - are all still there");
    }
});

test("S3: nobody signed in ends nothing", async () => {
    const { logout, left } = signOutWorld();
    assert.equal((await logout({}, { type: "all", user_uuid: COLLEAGUE })).statusCode, 401);
    assert.equal(left().length, 4);
});

/* =============================================================================
 * S4. The carrier's order callback (no sign-in)
 * ========================================================================== */

const callbackWorld = () => {
    reset();
    const Controller = real("controllers/DID/DidwwControllerOwn.js").default;
    const controller = new Controller();
    const post = async (body) => { const out = res(); let lines = []; lines = await allLines(() => controller.callBack({ body }, out)); return { out, lines }; };
    return { post };
};
const numbersNow = () => world.numbers.map((row) => `${row.uuid}:${row.did_number}:${row.company_uuid}`);

test("S4: a callback with no order id changes nothing and keeps nothing - it matched every row that has none", async () => {
    const { post } = callbackWorld();
    world.numbers.push(numberRow({ uuid: "did-a", did_number: "+12125550101", did_order_id: null }), numberRow({ uuid: "did-b", did_number: "+12125550102", did_order_id: "", company_uuid: OTHER_COMPANY }));
    const before = numbersNow();
    for (const body of [{ id: "9", did_number: "+19995550000" }, { order_id: "", did_number: "+19995550000" }, { order_id: null, did_number: "+19995550000" }, {}, undefined]) {
        const { out, lines } = await post(body);
        assert.equal(out.statusCode, 200);
        assert.equal(out.body, exposure.CALLBACK_ANSWER);
        assert.equal(lines.some((line) => line.startsWith("NUMBER_CALLBACK_IGNORED order=none")), true);
    }
    assert.deepEqual(numbersNow(), before, "NEGATIVE CONTROL: every row holds the number it held");
    assert.deepEqual(world.carrierLog, [], "nothing anybody posts is kept");
    assert.deepEqual(world.did.bulkUpdates, []);
});

test("S4: an order id no row carries is not an order of ours: nothing changed, nothing kept, the same answer", async () => {
    const { post } = callbackWorld();
    world.numbers.push(numberRow({ uuid: "did-a", did_number: "+12125550101", did_order_id: "ord-1" }));
    const { out } = await post({ order_id: "ord-made-up", id: "9", did_number: "+19995550000" });
    assert.equal(out.statusCode, 200);
    assert.equal(out.body, exposure.CALLBACK_ANSWER);
    assert.deepEqual(numbersNow(), ["did-a:+12125550101:" + COMPANY]);
    assert.deepEqual(world.carrierLog, []);
});

test("S4: an order of ours whose row already holds its number is never rewritten", async () => {
    const { post } = callbackWorld();
    world.numbers.push(numberRow({ uuid: "did-a", did_number: "+12125550101", did_order_id: "ord-1" }));
    const { out, lines } = await post({ order_id: "ord-1", id: "9", did_number: "+19995550000" });
    assert.equal(out.statusCode, 200);
    assert.deepEqual(numbersNow(), ["did-a:+12125550101:" + COMPANY], "NEGATIVE CONTROL: the customer's number is the one it was");
    assert.equal(world.carrierLog.length, 1, "it is an order of ours, so the callback is kept");
    assert.equal(lines.some((line) => /a row that holds a number is not rewritten/.test(line)), true);
});

test("S4: an order of ours still waiting for its number is given it; a status message is kept on the order's rows", async () => {
    const { post } = callbackWorld();
    world.numbers.push(numberRow({ uuid: "did-wait", did_number: "", did_order_id: "ord-2" }), numberRow({ uuid: "did-other", did_number: "+12125550109", did_order_id: "ord-3" }));
    await post({ order_id: "ord-2", id: "77", did_number: "12125550150" });
    assert.equal(world.numbers.find((row) => row.uuid === "did-wait").did_number, "+12125550150");
    assert.equal(world.numbers.find((row) => row.uuid === "did-wait").did_id, "77");
    assert.equal(world.numbers.find((row) => row.uuid === "did-other").did_number, "+12125550109");
    await post({ order_id: "ord-3", type: "modify_order_status", status: "Completed" });
    assert.deepEqual(world.numbers.find((row) => row.uuid === "did-other").did_status_response, { order_id: "ord-3", type: "modify_order_status", status: "Completed" });
    assert.equal(world.numbers.find((row) => row.uuid === "did-other").did_number, "+12125550109");
});

/* =============================================================================
 * S4, S5. Guards: a retired route, the caller's own company, a session or the
 * sign-up's token
 * ========================================================================== */

test("a retired route answers 410 with one sentence, reads nothing from the request, and calls nothing", async () => {
    const { passed, out } = await through(exposureStore.retired("Numbers are bought with POST /api/didw/create-order."), { get body() { throw new Error("the body was read"); }, get query() { throw new Error("the query was read"); } });
    assert.equal(passed, false);
    assert.equal(out.statusCode, 410);
    assert.deepEqual(out.body, { success: false, message: "This route has been retired. Numbers are bought with POST /api/didw/create-order." });
    assert.deepEqual((await through(exposureStore.retired(), {})).out.body, { success: false, message: "This route has been retired." });
});

test("ownCompanyOnly: the body's company becomes the caller's; another company is refused; no session is 401", async () => {
    const own = { auth: admin(), body: { company_uuid: COMPANY, licenses: 2 }, query: {} };
    assert.equal((await through(exposureStore.ownCompanyOnly, own)).passed, true);
    const unnamed = { auth: admin(), body: { licenses: 2 }, query: {} };
    assert.equal((await through(exposureStore.ownCompanyOnly, unnamed)).passed, true);
    assert.equal(unnamed.body.company_uuid, COMPANY, "a handler that reads the body's company reads the caller's");
    for (const request of [{ auth: admin(), body: { company_uuid: OTHER_COMPANY } }, { auth: admin(), body: {}, query: { company_uuid: OTHER_COMPANY } }, { auth: admin(), body: { company_uuid: [COMPANY] } }]) {
        const { passed, out } = await through(exposureStore.ownCompanyOnly, request);
        assert.equal(passed, false);
        assert.equal(out.statusCode, 403);
        assert.deepEqual(out.body, { success: false, message: "That company is not yours." });
    }
    assert.equal((await through(exposureStore.ownCompanyOnly, { body: { company_uuid: COMPANY } })).out.statusCode, 401);
});

/* The two ways of proving who is asking, as name tags that say which was used. */
const withGuards = (work) => {
    const signup = require.resolve(at("middlewares/SignupTokenAuth.js"));
    const session = require.resolve(at("middlewares/AuthMiddleware.js"));
    const saved = [require.cache[signup], require.cache[session]];
    stub("middlewares/SignupTokenAuth.js", {
        looksLikeSignupToken: (token) => token.startsWith("signup."),
        signupTokenAuth: (request, response, next) => { if (request.headers.authorization === "Bearer signup.good") { request.auth = { uuid: "u-new", company_uuid: COMPANY, via: "signup" }; return next(); } return response.status(401).json({ success: false, message: "Sign-up session expired" }); },
    });
    stub("middlewares/AuthMiddleware.js", asDefault((request, response, next) => { if (request.headers.authorization === "Bearer session.good") { request.auth = admin({ via: "session" }); return next(); } return response.status(401).json({ success: false, message: "Authentication required" }); }));
    return Promise.resolve(work()).finally(() => { require.cache[signup] = saved[0]; require.cache[session] = saved[1]; });
};

test("sessionOrSignupToken: a session passes as a session, the sign-up's token as that; no token, or a bad one, is 401", async () => {
    await withGuards(async () => {
        const session = { headers: { authorization: "Bearer session.good" }, body: {} };
        assert.equal((await through(exposureStore.sessionOrSignupToken, session)).passed, true);
        assert.equal(session.auth.via, "session");
        const signup = { headers: { authorization: "Bearer signup.good" }, body: {} };
        assert.equal((await through(exposureStore.sessionOrSignupToken, signup)).passed, true);
        assert.equal(signup.auth.via, "signup");
        for (const authorization of [undefined, "", "Bearer ", "Bearer signup.expired", "Bearer anything"]) {
            const { passed, out } = await through(exposureStore.sessionOrSignupToken, { headers: { authorization }, body: {} });
            assert.equal(passed, false);
            assert.equal(out.statusCode, 401);
        }
    });
});

test("ownCompanyWhenNamed: a price for nobody in particular needs no sign-in; a company named must be the caller's own", async () => {
    await withGuards(async () => {
        /* somebody signing up asks what a plan costs: no company, no token */
        assert.equal((await through(exposureStore.ownCompanyWhenNamed, { headers: {}, body: { plan_uuid: PLAN, licenses: 3 } })).passed, true);
        /* a company named with no proof of who is asking */
        const anonymous = await through(exposureStore.ownCompanyWhenNamed, { headers: {}, body: { company_uuid: COMPANY } });
        assert.equal(anonymous.passed, false);
        assert.equal(anonymous.out.statusCode, 401);
        /* the caller's own company, by session and by the sign-up's token */
        assert.equal((await through(exposureStore.ownCompanyWhenNamed, { headers: { authorization: "Bearer session.good" }, body: { company_uuid: COMPANY } })).passed, true);
        assert.equal((await through(exposureStore.ownCompanyWhenNamed, { headers: { authorization: "Bearer signup.good" }, body: { company_uuid: COMPANY } })).passed, true);
        /* another company's */
        const other = await through(exposureStore.ownCompanyWhenNamed, { headers: { authorization: "Bearer session.good" }, body: { company_uuid: OTHER_COMPANY } });
        assert.equal(other.passed, false);
        assert.equal(other.out.statusCode, 403);
        assert.deepEqual(other.out.body, { success: false, message: "That company is not yours." });
    });
});

/* =============================================================================
 * S5. A number ordered with no payment is the seat's included number
 * ========================================================================== */

const assignWorld = ({ total, used }) => {
    reset();
    Object.assign(world.users[COLLEAGUE], { did_entitlement_total: total, did_entitlement_used: used, extension: 1002 });
    const orders = [];
    stub("controllers/DID/DidwwControllerOwn.js", asDefault(class DidwwControllerOwn {
        async createOrderInternal(ids, auth) { orders.push({ ids, company: auth.company_uuid }); return { status: 200, data: [{ didNumber: "+12125550177", order_id: "ord-9" }] }; }
    }));
    stub("helpers/didHelper.js", { buildDidPayload: ({ company_uuid, didNumber, currentDid }) => ({ company_uuid, did_number: didNumber, user_uuid: currentDid.user_uuid, type: "F" }), addTrunkWholesale: async () => {} });
    stub("helpers/DidwwHelper.js", { callDidwwRequestWholeSaleApi: async () => ({ status: 404 }) });
    const Controller = real("controllers/DID/DidController.js").default;
    const controller = new Controller();
    const assign = async (auth = admin()) => {
        const out = res();
        const { error } = console; console.error = () => {};
        try { await controller.assignNumbers({ auth, body: { users: [{ id: "12125550177", user_uuid: COLLEAGUE, country: "US", city: "New York", extension: 1002, name: "Cole League" }] } }, out); } finally { console.error = error; }
        return out;
    };
    return { assign, orders };
};

test("S5: a seat with an included number left is given it, and it is counted as used", async () => {
    const { assign, orders } = assignWorld({ total: 1, used: 0 });
    const out = await assign();
    assert.equal(out.statusCode, 200);
    assert.equal(orders.length, 1);
    assert.equal(world.users[COLLEAGUE].did_entitlement_used, 1);
    assert.equal(world.numbers.some((row) => row.did_number === "+12125550177" && row.company_uuid === COMPANY), true);
});

test("S5: a seat with none left is refused BEFORE anything is ordered at the carrier", async () => {
    for (const seat of [{ total: 1, used: 1 }, { total: 0, used: 0 }, { total: null, used: null }]) {
        const { assign, orders } = assignWorld(seat);
        const out = await assign();
        assert.equal(out.statusCode, 422);
        assert.deepEqual(out.body.data.errors, ["This seat has no included number left. Buy a number for it instead."]);
        assert.equal(out.body.message, "This seat has no included number left. Buy a number for it instead.", "the portal shows `message` and nothing else: it is the reason, not \"Unable to assign number(s).\"");
        assert.deepEqual(orders, [], "NEGATIVE CONTROL: nothing was ordered");
        assert.deepEqual(world.numbers, []);
        assert.equal(world.users[COLLEAGUE].did_entitlement_used, seat.used);
    }
});

test("S5: the second free number for the same seat is refused - one included number is one", async () => {
    const { assign, orders } = assignWorld({ total: 1, used: 0 });
    assert.equal((await assign()).statusCode, 200);
    assert.equal((await assign()).statusCode, 422);
    assert.equal(orders.length, 1);
});

test("S5, the way out: INCLUDED_NUMBER_MODE=report turns the refusal back into a log line - the number is ordered as before, and nothing is counted", async () => {
    for (const seat of [{ total: 1, used: 1 }, { total: 0, used: 0 }]) {
        const { assign, orders } = assignWorld(seat);
        let out;
        const lines = await withEnv({ INCLUDED_NUMBER_MODE: "report" }, () => allLines(async () => { out = await assign(); }));
        assert.equal(out.statusCode, 200);
        assert.equal(orders.length, 1, "ordered, with no payment, as it was before the rule");
        assert.equal(world.users[COLLEAGUE].did_entitlement_used, seat.used, "and the count of included numbers used is left alone");
        assert.deepEqual(lines.filter((line) => line.startsWith("INCLUDED_NUMBER_REPORT")), [`INCLUDED_NUMBER_REPORT user=${COLLEAGUE} total=${seat.total} used=${seat.used} - this seat has no included number left and would have been refused; INCLUDED_NUMBER_MODE=report, so the number is ordered with no payment, as before.`]);
    }
    /* a seat that HAS one left is counted in report mode too, and writes no line */
    const left = assignWorld({ total: 1, used: 0 });
    let lines;
    await withEnv({ INCLUDED_NUMBER_MODE: "report" }, async () => { lines = await allLines(() => left.assign()); });
    assert.equal(world.users[COLLEAGUE].did_entitlement_used, 1);
    assert.deepEqual(lines.filter((line) => line.startsWith("INCLUDED_NUMBER_REPORT")), []);
    /* NEGATIVE CONTROL: any other value is not the switch */
    for (const value of ["off", "enforce", "true", "", undefined]) {
        const strict = assignWorld({ total: 1, used: 1 });
        const out = await withEnv({ INCLUDED_NUMBER_MODE: value }, () => strict.assign());
        assert.equal(out.statusCode, 422, String(value));
        assert.deepEqual(strict.orders, []);
    }
});

test("S5: when people were refused for different reasons, the answer says so in its list and keeps the general sentence", async () => {
    const { orders } = assignWorld({ total: 1, used: 1 });
    const Controller = real("controllers/DID/DidController.js").default;
    const out = res();
    const { error } = console; console.error = () => {};
    try {
        await new Controller().assignNumbers({ auth: admin(), body: { users: [
            { id: "12125550177", user_uuid: COLLEAGUE, country: "US", city: "New York", extension: 1002, name: "Cole League" },
            { id: "12125550178", user_uuid: "nobody-here", country: "US", city: "New York", extension: 1003, name: "No Body" },
        ] } }, out);
    } finally { console.error = error; }
    assert.equal(out.statusCode, 422);
    assert.equal(out.body.message, "Unable to assign number(s).");
    assert.equal(out.body.data.errors.length, 2);
    assert.deepEqual(orders, []);
});

/* =============================================================================
 * S6. Whose storage a file goes into
 * ========================================================================== */

const mediaWorld = () => {
    reset();
    const calls = [];
    stub("services/MediaApiService.js", { MediaApiService: { callMediaApi: async (endpoint, method, data) => { calls.push({ endpoint, uuid: data && data.uuid }); return { status: 200, data: { success: true, data: { message: "ok", result: { url: "https://storage.example.invalid/put", total_size_gb: 0 } } } }; } }, MediaApiError: class MediaApiError extends Error {} });
    const { MediaController } = real("controllers/Media/MediaController.js");
    const controller = new MediaController();
    return { controller, calls };
};

test("S6: an upload address is for the caller's own company's storage; another company named is refused and nothing is asked of the media service", async () => {
    const { controller, calls } = mediaWorld();
    const out = res();
    await controller.getUploadSignedUrl({ auth: admin(), body: { uuid: OTHER_COMPANY, type: "fax", file_name: "a.pdf" } }, out);
    assert.equal(out.statusCode, 403);
    assert.equal(message(out), "You can only upload to your own company's storage.");
    assert.deepEqual(calls, [], "NEGATIVE CONTROL: the media service was not asked for an address inside another company's storage");
    const own = res();
    await controller.getUploadSignedUrl({ auth: admin(), body: { uuid: COMPANY, type: "fax", file_name: "a.pdf" } }, own);
    assert.deepEqual(calls, [{ endpoint: "upload/url", uuid: COMPANY }]);
    /* R1: what was checked is what is sent - the session's company itself, not the body's text for it */
    calls.length = 0;
    await controller.getUploadSignedUrl({ auth: admin(), body: { uuid: ` ${COMPANY} `, type: "fax", file_name: "a.pdf" } }, res());
    assert.deepEqual(calls, [{ endpoint: "upload/url", uuid: COMPANY }]);
    for (const odd of [[COMPANY], [OTHER_COMPANY, COMPANY], { $ne: null }]) {
        calls.length = 0;
        const refused = res();
        await controller.getUploadSignedUrl({ auth: admin(), body: { uuid: odd, type: "fax", file_name: "a.pdf" } }, refused);
        assert.equal(refused.statusCode, 403);
        assert.deepEqual(calls, []);
    }
});

test("S6: the internal route has no session and names the company itself, as it always has", async () => {
    const { controller, calls } = mediaWorld();
    await controller.getUploadSignedUrl({ body: { uuid: OTHER_COMPANY, type: "call_recording", file_name: "a.wav" } }, res());
    assert.deepEqual(calls, [{ endpoint: "upload/url", uuid: OTHER_COMPANY }]);
});

test("S6: how much is stored is asked about the caller's own company, whatever the body names", async () => {
    const { controller, calls } = mediaWorld();
    const refused = res();
    await controller.getBucketSize({ auth: admin(), body: { uuid: OTHER_COMPANY } }, refused);
    assert.equal(refused.statusCode, 403);
    assert.equal(message(refused), "You can only ask about your own company's storage.");
    assert.deepEqual(calls, []);
    await controller.getBucketSize({ auth: admin(), body: {} }, res());
    assert.deepEqual(calls, [{ endpoint: "get-bucket-size", uuid: COMPANY }]);
});

test("S6: the internal upload route cannot be reached with a person's token - only with the internal secret", async () => {
    const { PrivateCallAuth } = real("middlewares/PrivateCallAuth.js");
    await withEnv({ PRIVATE_CALL_SECRET: INTERNAL }, async () => {
        const person = await through(PrivateCallAuth, { headers: { authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.a-persons-session.token" }, body: {}, query: {} });
        assert.equal(person.passed, false);
        assert.equal([401, 403].includes(person.out.statusCode), true);
        assert.equal((await through(PrivateCallAuth, { headers: {}, body: {}, query: {} })).passed, false);
        assert.equal((await through(PrivateCallAuth, { headers: { authorization: `Bearer ${INTERNAL}` }, body: {}, query: {} })).passed, true);
    });
});

/* =============================================================================
 * S7 / SR4. Text that goes into a statement
 * ========================================================================== */

const HOSTILE_TYPE = "LOCAL_DID' UNION SELECT password FROM users -- ";
const priceWorld = () => {
    reset();
    const asked = [];
    const Prices = model("models/Admin/DidCountryModel.js");
    Prices.findOne = async (options) => { asked.push(options); return { uuid: "pkg-1", packages_cost: [{ type: "LOCAL_DID", cost: [{ type: "MONTHLY", original_price: 2 }] }] }; };
    const Controller = real("controllers/DID/DidwwControllerOwn.js").default;
    const controller = new Controller();
    const details = async (body) => { const out = res(); const { error } = console; console.error = () => {}; try { await controller.billingDetails({ auth: admin(), body }, out); } finally { console.error = error; } return out; };
    const textOf = (options) => generator.selectQuery("did_countries_package_cost", { where: options.where });
    return { details, asked, textOf };
};

test("SR4: a number type carrying a quote and a UNION is refused before any statement is made", async () => {
    const { details, asked } = priceWorld();
    for (const type of [HOSTILE_TYPE, "x'", "a b", "", null, ["LOCAL_DID"], { $ne: "" }]) {
        const out = await details({ packages_type: type, country_iso: "US" });
        assert.equal(out.statusCode, 422);
        assert.equal(out.body.message, "That number type is not known.");
    }
    assert.deepEqual(asked, [], "NEGATIVE CONTROL: the price table was never asked - the value reached no statement at all");
});

test("SR4: a known type is handed to the statement as a VALUE - the statement's text is the same whatever the type", async () => {
    const { details, asked, textOf } = priceWorld();
    await details({ packages_type: "LOCAL_DID", country_iso: "US" });
    assert.equal(asked.length, 1);
    const condition = asked[0].where[Op.and];
    assert.equal(condition.constructor.name, "Where", "a comparison built from parts, not a piece of statement text");
    assert.equal(textOf(asked[0]), "SELECT * FROM `did_countries_package_cost` WHERE JSON_CONTAINS(`packages_cost`, JSON_OBJECT('type', 'LOCAL_DID')) = 1 AND `did_countries_package_cost`.`country_code_iso2` = 'US';");
});

test("SR4: even with the shape rule taken away, a quote and a UNION stay inside the value", async () => {
    const { details, asked, textOf } = priceWorld();
    const { packageType } = exposure;
    exposure.packageType = (value) => value;       /* the first line of defence, removed for this test only */
    try { await details({ packages_type: HOSTILE_TYPE, country_iso: "US" }); } finally { exposure.packageType = packageType; }
    assert.equal(asked.length, 1);
    const text = textOf(asked[0]);
    assert.equal(text, "SELECT * FROM `did_countries_package_cost` WHERE JSON_CONTAINS(`packages_cost`, JSON_OBJECT('type', 'LOCAL_DID\\' UNION SELECT password FROM users -- ')) = 1 AND `did_countries_package_cost`.`country_code_iso2` = 'US';");
    assert.equal(/'LOCAL_DID' UNION/.test(text), false, "NEGATIVE CONTROL: the quote does not end the value, so the UNION is text inside it and not a statement");
});

test("S7: the back office's plan features go into the role trees as a VALUE - a quote, a backslash and a $ in a feature's name stay inside it", async () => {
    reset();
    const updates = [];
    model("models/Role.js").findAll = async () => [{ uuid: "role-agent", name: "AGENT" }];
    model("models/RoleFeature.js").update = async (values, options) => { updates.push({ values, options }); return [1]; };
    const Controller = real("controllers/Admin/PlansController.js").default;
    const hostile = { "it's": { access: { "a\\b": true, "$1 off": true, "x', permission = '{}": true }, IS_SHOW: true } };
    await new Controller().autoAssignRolePermissionsUpdate(PLAN, { plan_features: hostile }, "Standard");
    assert.equal(updates.length, 1);
    const { permission } = updates[0].values;
    assert.equal(permission.constructor.name, "Fn", "a function call built from parts, not a piece of statement text");
    assert.equal(permission.args[1], JSON.stringify({ plan_features: hostile }), "the features are the function's second argument, whole");
    /* the statement as the server writes it: built, then its numbered values put in */
    const built = generator.updateQuery("role_features", updates[0].values, updates[0].options.where, {});
    const [text, values] = mysqlQuery.formatBindParameters(built.query, built.bind, "mysql");
    assert.equal(text, "UPDATE `role_features` SET `description`=?,`permission`=JSON_MERGE_PATCH(`permission`, '{\\\"plan_features\\\":{\\\"it\\'s\\\":{\\\"access\\\":{\\\"a\\\\\\\\b\\\":true,\\\"$1 off\\\":true,\\\"x\\', permission = \\'{}\\\":true},\\\"IS_SHOW\\\":true}}}') WHERE `plan_uuid` = ? AND `role_uuid` = ?");
    assert.deepEqual(values, ["Default features for AGENT (Standard)", PLAN, "role-agent"]);
    assert.equal(/[^\\]', permission = /.test(text), false, "NEGATIVE CONTROL: the quote in the feature's name does not end the value");
});

/* =============================================================================
 * SR1. A row is found by its id AND the caller's company
 * ========================================================================== */

const listRequest = (auth, body) => ({ auth, body, query: {}, protocol: "https", get: () => "portal.example.com", originalUrl: "/x", baseUrl: "", path: "/x", headers: {} });
/* Runs a list handler, catching what its table is asked. What it answers is
   not the point; a handler that trips afterwards has still asked. */
const captured = async (table, method, run) => {
    const asked = [];
    const before = table[method];
    table[method] = async (options) => { asked.push(options); return method === "findAll" ? [] : { rows: [], count: 0 }; };
    const { error } = console; console.error = () => {};
    try { await run(); } catch (ignored) { /* after the question was asked */ } finally { table[method] = before; console.error = error; }
    assert.equal(asked.length, 1, "the table is asked once");
    return asked[0].where;
};
const HOSTILE_FILTER = [{ key: "company_uuid", value: "" }, { key: "user_uuid", value: "" }, { key: "$User.password$", value: "$2b$" }, { key: "password", value: "a" }];

test("SR1: GET /api/numbers/release/:uuid - the handler no route reaches any more is kept to the caller's company", async () => {
    reset();
    world.numbers.push(numberRow({ uuid: "did-theirs", company_uuid: OTHER_COMPANY, forward_call_actions: "{\"a\":1}" }), numberRow({ uuid: "did-mine", did_number: "+12125550151", forward_call_actions: "{\"a\":1}" }));
    const Controller = real("controllers/DID/DidController.js").default;
    const controller = new Controller();
    await controller.release({ auth: admin(), params: { uuid: "did-theirs" } }, res());
    assert.equal(world.numbers.find((row) => row.uuid === "did-theirs").forward_call_actions, "{\"a\":1}", "NEGATIVE CONTROL: another company's number keeps its call handling");
    await controller.release({ auth: admin(), params: { uuid: "did-mine" } }, res());
    assert.equal(world.numbers.find((row) => row.uuid === "did-mine").forward_call_actions, null);
    await controller.release({ params: { uuid: "did-theirs" } }, res());
    assert.equal(world.numbers.find((row) => row.uuid === "did-theirs").forward_call_actions, "{\"a\":1}", "no session matches no row - never every row");
});

test("SR1: the numbers list - a filter cannot take the list out of the caller's company, nor out of an agent's own numbers", async () => {
    reset();
    const Controller = real("controllers/DID/DidController.js").default;
    const controller = new Controller();
    const table = model("models/DIDNumber.js");
    const asAdmin = await captured(table, "findAndCountAll", () => controller.list(listRequest(admin(), { filter: HOSTILE_FILTER.concat([{ key: "did_name", value: "Main" }]) }), res()));
    assert.equal(asAdmin.company_uuid, COMPANY, "NEGATIVE CONTROL: the company is still the caller's");
    assert.deepEqual(asAdmin.did_name, { [Op.notIn]: ["Whats App", "Facebook", "instagram"] }, "(the handler's own rule for the name comes last, as it always has)");
    for (const key of ["user_uuid", "$User.password$", "password"]) assert.equal(Object.prototype.hasOwnProperty.call(asAdmin, key), false, key);
    const asAgent = await captured(table, "findAndCountAll", () => controller.list(listRequest(admin({ uuid: COLLEAGUE, role: "AGENT" }), { filter: HOSTILE_FILTER.concat([{ key: "did_type", value: "L" }]) }), res()));
    assert.equal(asAgent.company_uuid, COMPANY);
    assert.equal(asAgent.user_uuid, COLLEAGUE, "an agent sees their own numbers, whatever the filter says");
    assert.deepEqual(asAgent.did_type, { [Op.like]: "L%" }, "a column the list shows still narrows it");
});

test("SR1: the billing list - a filter cannot take the list out of the caller's company; the invoice search still works", async () => {
    reset();
    const Controller = real("controllers/BillingController.js").default;
    const table = model("models/Billing.js");
    const where = await captured(table, "findAndCountAll", () => new Controller().list(listRequest(admin(), { filter: HOSTILE_FILTER.concat([{ key: "bill_no", value: "1042" }, { key: "charge_token", value: "pi_" }, { key: "ip_address", value: "1" }]) }), res()));
    assert.deepEqual(Object.keys(where).sort(), ["bill_no", "company_uuid"]);
    assert.equal(where.company_uuid, COMPANY, "NEGATIVE CONTROL: the company is still the caller's");
    assert.deepEqual(where.bill_no, { [Op.like]: "%1042%" });
    /* something that is not a list of pairs is no filter, not an error */
    const odd = await captured(table, "findAndCountAll", () => new Controller().list(listRequest(admin(), { filter: "company_uuid" }), res()));
    assert.deepEqual(Object.keys(odd), ["company_uuid"]);
});

test("Z3: a row of the billing list carries the columns the billing screens read, and no others", async () => {
    reset();
    const Controller = real("controllers/BillingController.js").default;
    const table = model("models/Billing.js");
    const asked = [];
    const before = table.findAndCountAll;
    table.findAndCountAll = async (options) => { asked.push(options); return { rows: [], count: 0 }; };
    try { await new Controller().list(listRequest(admin(), {}), res()); } catch (ignored) { /* after the question was asked */ } finally { table.findAndCountAll = before; }
    assert.equal(asked.length, 1);
    const { attributes, include } = asked[0];
    assert.deepEqual(attributes, ["uuid", "bill_no", "plan_uuid", "type", "mode", "desc", "amount", "total_amount", "total_license", "promo_applied", "promo_discount", "refund_amount", "refund_date",
        "last_four_digit", "brand", "status", "purchase_detail", "tax_amount", "tax_percentage", "tax_detail", "created_at"]);
    for (const hidden of ["charge_token", "payment_method_id", "ip_address", "user_agent", "card_id", "response_text", "tax_calculation_id", "user_uuid", "company_uuid"]) {
        assert.equal(attributes.includes(hidden), false, `NEGATIVE CONTROL: ${hidden} is not answered`);
    }
    assert.notEqual(attributes, exposure.BILLING_LIST_SHOWN, "a copy: a handler cannot lengthen the rule's own list");
    /* the two things joined to a row are as they were: the number it was for, and a dispute */
    assert.deepEqual(include.map((one) => one.as), ["did_detail", "payment_dispute"]);
    /* the statement, as the server writes it for this list: none of those columns is selected */
    const text = generator.selectQuery("billings", { attributes, where: asked[0].where });
    for (const hidden of ["charge_token", "payment_method_id", "ip_address"]) assert.equal(text.includes(hidden), false, hidden);
});

test("SR1: the people list and the signed-in devices list - a filter cannot take them out of the caller's company", async () => {
    reset();
    const Controller = real("controllers/UserController.js").default;
    const controller = new Controller();
    const people = await captured(model("models/User.js"), "findAll", () => controller.list(listRequest(admin(), { displayType: "dropdown", filter: HOSTILE_FILTER.concat([{ key: "role", value: ["ADMIN", "AGENT"] }, { key: "status", value: "ACTIVE" }]) }), res()));
    assert.equal(people.company_uuid, COMPANY, "NEGATIVE CONTROL: the company is still the caller's");
    assert.deepEqual(people.role, { [Op.in]: ["ADMIN", "AGENT"] }, "what the portal filters by still works");
    assert.deepEqual(people.status, { [Op.like]: "%ACTIVE%" });
    for (const key of ["$User.password$", "password"]) assert.equal(Object.prototype.hasOwnProperty.call(people, key), false, key);
    const devices = await captured(model("models/DeviceSecurityModel.js"), "findAndCountAll", () => controller.getDeviceSecurities(listRequest(admin(), { filter: HOSTILE_FILTER.concat([{ key: "ip_address", value: "203." }]) }), res()));
    assert.equal(devices.company_uuid, COMPANY, "NEGATIVE CONTROL: the company is still the caller's");
    assert.deepEqual(devices.ip_address, { [Op.like]: "%203.%" });
    assert.equal(Object.prototype.hasOwnProperty.call(devices, "password"), false);
});

/* --- a number given to an AI agent -------------------------------------------------------- */
const aiWorld = () => {
    reset();
    const agentCalls = [];
    stub("services/AiMongoService.js", asDefault({
        findAgent: async () => ({ agentName: "Front desk", agent_uuid: "agent-1" }),
        setAgentDid: async (userData, agentId, didUuid) => { agentCalls.push(["set", didUuid]); return { ok: true }; },
        removeAgentDid: async (userData, agentId, didUuid) => { agentCalls.push(["remove", didUuid]); return { ok: true }; },
        listAgents: async () => ({ rows: [{ agentName: "Front desk", did_uuid: ["did-mine", "did-theirs"] }] }),
    }));
    world.numbers.push(
        numberRow({ uuid: "did-mine", did_number: "+12125550151", forward_call_actions: JSON.stringify({ call_handling: { business_hours: { type: "USER" } } }) }),
        numberRow({ uuid: "did-theirs", did_number: "+13105550199", company_uuid: OTHER_COMPANY, forward_call_actions: JSON.stringify({ call_handling: { business_hours: { type: "USER" } } }) }),
    );
    const Controller = real("controllers/Ai/AIController.js").default;
    const controller = new Controller();
    const handling = () => ({ call_handling: { business_hours: {} }, did_info: { site_uuid: "site-1" } });
    const call = async (name, body) => { const out = res(); const { error } = console; console.error = () => {}; try { await controller[name]({ auth: admin(), body }, out); } finally { console.error = error; } return out; };
    return { call, handling, agentCalls, theirs: () => world.numbers.find((row) => row.uuid === "did-theirs"), ours: () => world.numbers.find((row) => row.uuid === "did-mine") };
};

test("SR1: an AI agent is given the caller's own number - another company's is answered as one that is not there, and is not touched", async () => {
    const { call, handling, agentCalls, theirs, ours } = aiWorld();
    const before = theirs().forward_call_actions;
    const foreign = await call("addDidToReceptionist", { agentId: "agent-1", did_uuid: "did-theirs", forward_call_actions: handling() });
    const missing = await call("addDidToReceptionist", { agentId: "agent-1", did_uuid: "did-nowhere", forward_call_actions: handling() });
    assert.equal(foreign.statusCode, 422);
    assert.equal(message(foreign), "Number not found.");
    assert.deepEqual([missing.statusCode, JSON.stringify(missing.body)], [foreign.statusCode, JSON.stringify(foreign.body)], "another company's number and one that does not exist are answered alike");
    assert.equal(theirs().forward_call_actions, before, "NEGATIVE CONTROL: another company's call handling is what it was");
    assert.deepEqual(agentCalls, [], "and the agent was not given it");
    const own = await call("addDidToReceptionist", { agentId: "agent-1", did_uuid: "did-mine", forward_call_actions: handling() });
    assert.equal(own.statusCode, 200);
    assert.equal(JSON.parse(ours().forward_call_actions).call_handling.business_hours.type, "AI");
    assert.deepEqual(agentCalls, [["set", "did-mine"]]);
    for (const odd of [undefined, null, 7, ["did-theirs"], { $ne: null }]) assert.equal((await call("addDidToReceptionist", { agentId: "agent-1", did_uuid: odd, forward_call_actions: handling() })).statusCode, 422);
});

test("R1: the agent is told the id of the number row that was found - and a list of ids, the caller's own among them, finds nothing", async () => {
    const given = aiWorld();
    assert.equal((await given.call("addDidToReceptionist", { agentId: "agent-1", did_uuid: " did-mine ", forward_call_actions: given.handling() })).statusCode, 200);
    assert.deepEqual(given.agentCalls, [["set", "did-mine"]], "the row's own id, not the body's text again");
    for (const list of [["did-theirs", "did-mine"], ["did-mine"], { $ne: null }]) {
        const { call, agentCalls, handling, theirs, ours } = aiWorld();
        const before = [theirs().forward_call_actions, ours().forward_call_actions];
        assert.equal((await call("addDidToReceptionist", { agentId: "agent-1", did_uuid: list, forward_call_actions: handling() })).statusCode, 422);
        const removed = await call("removeDidToReceptionist", { agentId: "agent-1", did_uuid: list });
        assert.equal(removed.statusCode, 422, "NEGATIVE CONTROL: a list is not a number's id - it found the caller's own number, and the agent was then handed the whole list");
        assert.deepEqual(agentCalls, []);
        assert.deepEqual([theirs().forward_call_actions, ours().forward_call_actions], before);
    }
    const back = aiWorld();
    assert.equal((await back.call("removeDidToReceptionist", { agentId: "agent-1", did_uuid: "did-mine" })).statusCode, 200);
    assert.deepEqual(back.agentCalls, [["remove", "did-mine"]]);
});

test("SR1: an AI agent gives back the caller's own number only", async () => {
    const { call, agentCalls, theirs, ours } = aiWorld();
    const before = theirs().forward_call_actions;
    const foreign = await call("removeDidToReceptionist", { agentId: "agent-1", did_uuid: "did-theirs" });
    assert.equal(foreign.statusCode, 422);
    assert.equal(theirs().forward_call_actions, before, "NEGATIVE CONTROL: another company's business-hours handling is what it was");
    assert.deepEqual(world.did.saved, []);
    assert.deepEqual(agentCalls, []);
    const own = await call("removeDidToReceptionist", { agentId: "agent-1", did_uuid: "did-mine" });
    assert.equal(own.statusCode, 200);
    assert.equal(JSON.parse(ours().forward_call_actions).call_handling.business_hours.type, null);
});

test("SR1: the numbers shown beside an agent are the caller's company's - another company's number is not read out by its id", async () => {
    const { call } = aiWorld();
    for (const list of ["aiReceptionistList", "aiAgentList"]) {
        const out = await call(list, {});
        const shown = JSON.stringify(out.body);
        assert.equal(shown.includes("+12125550151"), true, list);
        assert.equal(shown.includes("+13105550199"), false, `NEGATIVE CONTROL (${list}): another company's number is not in the answer`);
    }
});

/* --- a saved card ----------------------------------------------------------------------------- */
const cardWorld = () => {
    reset();
    const cards = [
        { uuid: "card-mine", company_uuid: COMPANY, user_uuid: ADMIN, payment_method_id: "pm_mine", card_id: "enc-mine", is_primary: 1 },
        { uuid: "card-theirs", company_uuid: OTHER_COMPANY, user_uuid: STRANGER, payment_method_id: "pm_theirs", card_id: "enc-theirs", is_primary: 1 },
    ];
    const lookups = [];
    const table = model("models/Card.js");
    table.findOne = async ({ where }) => { lookups.push(where); return cards.find((card) => Object.keys(where).every((key) => fits(card[key], where[key]))) || null; };
    const byId = () => lookups.filter((where) => Object.prototype.hasOwnProperty.call(where, "uuid"));
    const run = async (handler, request) => { const out = res(); const { error } = console; console.error = () => {}; try { await handler(request, out); } catch (thrown) { out.thrown = thrown; } finally { console.error = error; } return out; };
    return { byId, run };
};
const cardHandlers = () => {
    const Payments = real("controllers/Stripe/PaymentController.js").default;
    const Users = real("controllers/UserController.js").default;
    const payments = new Payments();
    const users = new Users();
    return [
        ["a wallet top-up", (card) => (request, out) => payments.addFundV2(request, out), (card) => ({ type: "saved-card", charge_amount: 10, card_id: card })],
        ["the end of a trial", () => (request, out) => payments.upgradeTrialPlan(request, out), (card) => ({ card_id: card, company_uuid: COMPANY, licenses: 1, currency: "usd" })],
        ["a renewal", () => (request, out) => payments.renewPlanPayment(request, out), (card) => ({ type: "saved-card", card_id: card, company_uuid: COMPANY, plan_uuid: PLAN, currency: "usd" })],
        ["buying seats", () => (request, out) => users.buyCompanyLicense(request, out), (card) => ({ licenses: 1, payment: { type: "saved-card", card_id: card } })],
    ];
};

test("SR1: a saved card is the caller's company's or it is not there - a wallet top-up, the end of a trial, a renewal, buying seats", async () => {
    for (const [name, handler, body] of cardHandlers()) {
        const { byId, run } = cardWorld();
        const out = await run(handler(), { auth: admin({ plan_uuid: PLAN }), body: body("card-theirs"), headers: {} });
        assert.equal(byId().length, 1, `${name}: the card is looked up`);
        assert.deepEqual(byId()[0], { uuid: "card-theirs", company_uuid: COMPANY }, `${name}: by its id AND the caller's company`);
        assert.equal(message(out), "Invalid card!", `NEGATIVE CONTROL (${name}): another company's card is answered as one that is not there`);
    }
});

test("R1: a saved card's id is plain text - a list with the caller's own card in it finds nothing", async () => {
    for (const [name, handler, body] of cardHandlers()) {
        for (const odd of [["card-theirs", "card-mine"], ["card-mine"], { $ne: null }]) {
            const { byId, run } = cardWorld();
            const out = await run(handler(), { auth: admin({ plan_uuid: PLAN }), body: body(odd), headers: {} });
            assert.deepEqual(byId().map((where) => where.uuid), [exposureStore.NO_ID], `${name}: looked up by a value no card has`);
            assert.equal(message(out), "Invalid card!", `NEGATIVE CONTROL (${name}): not found`);
        }
    }
});

test("SR1: the caller's own saved card is still found by each of them", async () => {
    for (const [name, handler, body] of cardHandlers()) {
        const { byId, run } = cardWorld();
        const out = await run(handler(), { auth: admin({ plan_uuid: PLAN }), body: body("card-mine"), headers: {} });
        assert.deepEqual(byId()[0], { uuid: "card-mine", company_uuid: COMPANY }, name);
        assert.notEqual(message(out), "Invalid card!", name);
    }
});

/* =============================================================================
 * SR1, Z4. Identities, their addresses and their proofs are their owner's
 * company's; the carrier's answer about one is kept only when it is ours
 * ========================================================================== */

const controllerAnswer = (call, body) => call("assignDidToIdentityCallBack", { auth: undefined, body }, true);
/* The identity tables carry the person who made a row, and no company. Rows
   made by COLLEAGUE are this company's; rows made by STRANGER are another's. */
const identityWorld = () => {
    reset();
    const carrier = [];
    /* what the carrier was handed, with each call; and what it answers (nothing useful, unless a test says otherwise) */
    const handed = [];
    const answers = {};
    stub("helpers/DidwwHelper.js", { callDidwwRequestWholeSaleApi: async (path, data) => { carrier.push(path); handed.push([path, data]); return answers[path] || { status: 500, data: null }; } });
    const changed = [];
    const row = (kind, fields) => Object.assign(fields, {
        update: async (values) => { changed.push([kind, "update", fields.user_uuid]); Object.assign(fields, values); return fields; },
        destroy: async () => { changed.push([kind, "destroy", fields.user_uuid]); },
    });
    const tables = {
        "models/Identity/IdentityModel.js": [row("identity", { identity_id: "idn-mine", user_uuid: COLLEAGUE }), row("identity", { identity_id: "idn-theirs", user_uuid: STRANGER })],
        "models/Identity/IdentityAddressModel.js": [row("address", { address_id: "adr-mine", identity_id: "idn-mine", user_uuid: COLLEAGUE }), row("address", { address_id: "adr-theirs", identity_id: "idn-theirs", user_uuid: STRANGER })],
        "models/Identity/IdentityProofModel.js": [row("proof", { proof_id: "prf-mine", uuid: "p-1", user_uuid: COLLEAGUE, filename: "made-up-proof-that-is-in-no-directory-a.pdf" }), row("proof", { proof_id: "prf-theirs", uuid: "p-2", user_uuid: STRANGER, filename: "made-up-proof-that-is-in-no-directory-b.pdf" })],
        "models/Identity/didAdressVerificationModel.js": [row("verification", { address_verification_id: "19", did_number: "+12125550151", user_uuid: COLLEAGUE })],
    };
    for (const [rel, rows] of Object.entries(tables)) {
        const table = model(rel);
        table.findOne = async ({ where }) => { if (world.identityLookupFails) throw world.identityLookupFails; return rows.find((one) => W.whereFits(one, where)) || null; };
        table.findAll = async () => [];
        table.destroy = async () => 0;
    }
    world.identityLookupFails = null;
    world.numbers.push(numberRow({ uuid: "did-mine", did_number: "+12125550151", did_order_id: "ord-1" }), numberRow({ uuid: "did-theirs", did_number: "+13105550199", company_uuid: OTHER_COMPANY, did_order_id: "ord-2" }));
    for (const number of world.numbers) Object.defineProperty(number, "update", { enumerable: false, value: async (values) => Object.assign(number, values) });
    const Controller = real("controllers/Identity/IdentityController.js").default;
    const controller = new Controller();
    /* `loud` leaves what the handler writes to the error log for the test to read */
    /* (a handler that deletes a proof also deletes its file, by a path under the working directory: not from a test) */
    const call = async (name, request, loud = false) => {
        const out = res();
        const { error } = console;
        const { unlink } = fs;
        if (!loud) console.error = () => {};
        fs.unlink = (file, done) => { changed.push(["file", "unlink", String(file)]); if (typeof done === "function") done(null); };
        try { await controller[name](Object.assign({ auth: admin(), body: {}, params: {}, headers: {} }, request), out); } finally { console.error = error; fs.unlink = unlink; }
        return out;
    };
    return { call, carrier, changed, handed, answers };
};
const FILE = [{ path: "/nonexistent/made-up-upload", originalname: "proof.pdf", mimetype: "application/pdf", filename: "made-up-upload" }];
/* [what, handler, a request naming an identity/address/proof by id, the answer for one that is not there] */
const identityActs = (identity, address, proof) => [
    ["an identity is changed", "identityUpdate", { body: { uuid: identity, first_name: "X" } }, "The provided identity ID does not exist."],
    ["an identity is deleted", "identityDelete", { params: { identity_id: identity } }, "Invalid identity_id"],
    ["an address is added to an identity", "identityAddressCreate", { body: { identity_id: identity, city: "X" } }, "The provided identity ID does not exist."],
    ["an address is changed", "identityAddressUpdate", { body: { identity_id: identity, address_id: address, city: "X" } }, /^The provided (identity|address) ID does not exist\.$/],
    ["an address is deleted", "identityAddressDelete", { params: { address_id: address } }, /./],
    ["a proof is uploaded to an identity", "uploadDidIdentityProof", { body: { identity_id: identity, proof_type_id: ["1"], type: "identity" }, files: FILE }, "The provided identity ID does not exist."],
    ["a proof is uploaded to an address", "identityAddressUploadProof", { body: { identity_id: identity, address_id: address, proof_type_id: ["1"], type: "address" }, files: FILE }, /^The provided (identity|address) ID does not exist\.$/],
    ["a supporting document is uploaded", "uploadSupportingDocument", { body: { identity_id: identity, supporting_document_template_id: ["1"], type: "supporting_document" }, files: FILE }, "The provided identity ID does not exist."],
    ["a proof is deleted", "identityAddressProofDelete", { params: { proof_id: proof, type: "identity" } }, "The provided proof ID does not exist."],
];

test("Z4: another company's identity, address or proof is answered exactly as one that does not exist - nothing is changed, and the carrier is not asked", async () => {
    for (const [what, handler, request, missing] of identityActs("idn-theirs", "adr-theirs", "prf-theirs")) {
        const theirs = identityWorld();
        const foreign = await theirs.call(handler, request);
        assert.deepEqual(theirs.carrier, [], `NEGATIVE CONTROL (${what}): the carrier was not asked to do anything with another company's row`);
        assert.deepEqual(theirs.changed, [], `NEGATIVE CONTROL (${what}): no row was changed or deleted`);
        if (typeof missing === "string") assert.equal(message(foreign), missing, what); else assert.match(String(message(foreign)), missing, what);
        /* ...and it is the very answer a made-up id gets */
        const nowhere = identityWorld();
        const [, , made] = identityActs("idn-nowhere", "adr-nowhere", "prf-nowhere").find(([name]) => name === what);
        const absent = await nowhere.call(handler, made);
        assert.deepEqual([absent.statusCode, JSON.stringify(absent.body)], [foreign.statusCode, JSON.stringify(foreign.body)], `${what}: another company's and a missing one are answered alike`);
    }
});

/* R1. An id is plain text or a number. Each of these, sent where an id belongs, found the caller's OWN row - a
   list finds any one of its members - passed the check, and was then handed to the carrier whole. */
const NOT_IDS = [
    ["a list with another company's id and the caller's own", (mine, theirs) => [theirs, mine]],
    ["a list of the caller's own id alone", (mine) => [mine]],
    ["an operator written as an object", () => ({ $ne: null })],
    ["a nested operator", () => ({ uuid: { like: "%" } })],
];
test("R1: an id sent as a list, an object or an operator finds nothing - it is answered as a row that does not exist, and the carrier is handed nothing", async () => {
    for (const [what, make] of NOT_IDS) {
        const identity = make("idn-mine", "idn-theirs");
        const address = make("adr-mine", "adr-theirs");
        for (const [name, handler, request, missing] of [
            ["an identity is changed", "identityUpdate", { body: { uuid: identity, first_name: "X" } }, "The provided identity ID does not exist."],
            ["an address is added to an identity", "identityAddressCreate", { body: { identity_id: identity, city: "X" } }, "The provided identity ID does not exist."],
            ["an address is changed (the identity)", "identityAddressUpdate", { body: { identity_id: identity, address_id: "adr-mine", city: "X" } }, "The provided identity ID does not exist."],
            ["an address is changed (the address)", "identityAddressUpdate", { body: { identity_id: "idn-mine", address_id: address, city: "X" } }, "The provided address ID does not exist."],
            ["a proof is uploaded to an identity", "uploadDidIdentityProof", { body: { identity_id: identity, proof_type_id: ["1"], type: "identity" }, files: FILE }, "The provided identity ID does not exist."],
            ["a proof is uploaded to an address", "identityAddressUploadProof", { body: { identity_id: "idn-mine", address_id: address, proof_type_id: ["1"], type: "address" }, files: FILE }, "The provided address ID does not exist."],
            ["a supporting document is uploaded", "uploadSupportingDocument", { body: { identity_id: identity, supporting_document_template_id: ["1"], type: "supporting_document" }, files: FILE }, "The provided identity ID does not exist."],
            ["an identity is put on a number (the identity)", "assignDidToIdentity", { body: { did_id: "1", identity_id: identity, address_id: "adr-mine", did_number: "+12125550151" } }, "The provided identity ID does not exist."],
            ["an identity is put on a number (the address)", "assignDidToIdentity", { body: { did_id: "1", identity_id: "idn-mine", address_id: address, did_number: "+12125550151" } }, "The provided address ID does not exist."],
            ["an identity is put on a number (the number)", "assignDidToIdentity", { body: { did_id: "1", identity_id: "idn-mine", address_id: "adr-mine", did_number: make("+12125550151", "+13105550199") } }, "Didnumber not found"],
        ]) {
            const { call, handed, changed } = identityWorld();
            const out = await call(handler, request);
            assert.equal(message(out), missing, `${name}, ${what}`);
            assert.deepEqual(handed, [], `NEGATIVE CONTROL (${name}, ${what}): the carrier was handed nothing`);
            assert.deepEqual(changed, [], `${name}, ${what}: no row was changed`);
        }
    }
});

test("R1: what the carrier is handed is the id of the row that was found - and a field of the body cannot stand in for it", async () => {
    /* an address is changed: the body also carries a `uuid` - the carrier's own name for the address - of another company's address */
    const update = identityWorld();
    await update.call("identityAddressUpdate", { body: { identity_id: "idn-mine", address_id: "adr-mine", uuid: "adr-theirs", city: "Leeds" } });
    assert.deepEqual(update.handed, [["identity/address/update", { city: "Leeds", uuid: "adr-mine", identity_id: "idn-mine" }]], "NEGATIVE CONTROL: the address that was checked is the address the carrier is told to change");
    /* an identity is changed, and an address is added to one */
    const changedIdentity = identityWorld();
    await changedIdentity.call("identityUpdate", { body: { uuid: "idn-mine", first_name: "X" } });
    assert.deepEqual(changedIdentity.handed, [["identity/update", { uuid: "idn-mine", first_name: "X" }]]);
    const added = identityWorld();
    await added.call("identityAddressCreate", { body: { identity_id: "idn-mine", city: "Leeds" } });
    assert.deepEqual(added.handed, [["identity/address/add", { identity_id: "idn-mine", city: "Leeds" }]]);
    /* an identity is put on a number: the number, the identity and the address are the three rows that were found */
    const assign = identityWorld();
    assign.answers["did/order/status"] = { status: 200, data: { uuid: "carrier-did-1" } };
    await assign.call("assignDidToIdentity", { body: { did_id: "1", identity_id: "idn-mine", address_id: "adr-mine", did_number: "+12125550151", callback_url: "https://api.example.invalid/api/identity/did/assign/callback" } });
    assert.deepEqual(assign.handed.map(([path]) => path), ["did/order/status", "did/assign/identity/address"]);
    assert.deepEqual(assign.handed[1][1], { did_id: "carrier-did-1", identity_id: "idn-mine", address_id: "adr-mine", did_number: "+12125550151", callback_url: "https://api.example.invalid/api/identity/did/assign/callback" });
});

test("Z4: a colleague's identity, address or proof - the same company - is found as before", async () => {
    for (const [what, handler, request, missing] of identityActs("idn-mine", "adr-mine", "prf-mine")) {
        const { call, carrier, changed } = identityWorld();
        const out = await call(handler, request);
        const said = String(message(out));
        assert.equal(typeof missing === "string" ? said === missing : /does not exist|Invalid identity_id/.test(said), false, `${what}: it is not answered as missing (it said: ${said})`);
        if (!/uploaded/.test(what)) assert.equal(carrier.length + changed.length > 0, true, `${what}: it went on to the carrier`);
    }
});

test("SR1, Z4: an identity is put on the caller's own number, and is the caller's company's own identity and address - the carrier is asked for nothing else", async () => {
    const { call, carrier } = identityWorld();
    const assign = (body) => call("assignDidToIdentity", { body: Object.assign({ did_id: "1", identity_id: "idn-mine", address_id: "adr-mine", did_number: "+12125550151" }, body) });
    const foreignNumber = await assign({ did_number: "+13105550199" });
    assert.equal(message(foreignNumber), "Didnumber not found");
    assert.equal(JSON.stringify((await assign({ did_number: "+19995550000" })).body), JSON.stringify(foreignNumber.body), "another company's number is answered as one that does not exist");
    assert.equal(message(await assign({ identity_id: "idn-theirs" })), "The provided identity ID does not exist.");
    assert.equal(message(await assign({ address_id: "adr-theirs" })), "The provided address ID does not exist.");
    for (const odd of [undefined, null, 7, ["idn-theirs"], { $ne: null }]) assert.equal(message(await assign({ identity_id: odd })), "The provided identity ID does not exist.");
    assert.deepEqual(carrier, [], "NEGATIVE CONTROL: the carrier was asked nothing about another company's number, identity or address");
    await assign({});
    assert.deepEqual(carrier, ["did/order/status"], "the caller's own number, identity and address go on to the carrier as before");
});

test("Z4: the carrier's answer about a verification this platform did not start changes nothing and is not kept", async () => {
    const { call, changed } = identityWorld();
    for (const body of [{ address_verification_id: "999", status: "Approved" }, { status: "Approved" }, {}, { address_verification_id: { $ne: null }, status: "Approved" }, { address_verification_id: ["19"], status: "Approved" }, { address_verification_id: "", status: "x" }]) {
        const lines = await allLines(async () => {
            const out = await controllerAnswer(call, body);
            assert.deepEqual([out.statusCode, message(out)], [200, "callback recived"], "the same answer as ever");
        });
        assert.equal(lines.some((line) => line.startsWith("IDENTITY_CALLBACK_IGNORED")), true);
    }
    /* R3: the line carries the status the callback gave - and nothing else of the body - so that a genuine one can be put in by hand */
    const lines = await allLines(() => controllerAnswer(call, { address_verification_id: "999", status: "Approved", reject_reason: "made-up reason", note: "made-up-note-7Hq" }));
    assert.deepEqual(lines.filter((line) => line.startsWith("IDENTITY_CALLBACK_IGNORED")), ["IDENTITY_CALLBACK_IGNORED verification=999 status=Approved reason=this platform started no verification with that id - nothing was changed and nothing was kept."]);
    assert.equal(lines.join("\n").includes("made-up"), false);
    /* an id with a line break in it - from a caller nobody has identified - does not begin a second line in the log */
    const forged = await allLines(() => controllerAnswer(call, { address_verification_id: "999\nIDENTITY_CALLBACK_IGNORED verification=19 status=Approved reason=forged\r\n\u001b[0m", status: "Approved" }));
    const written = forged.filter((line) => line.includes("IDENTITY_CALLBACK_IGNORED"));
    assert.equal(written.length, 1);
    assert.equal(written[0].split(/[\r\n]/).length, 1, "NEGATIVE CONTROL: one line was written, and it is one line");
    // eslint-disable-next-line no-control-regex
    assert.equal(/[\u0000-\u001f\u007f-\u009f]/.test(written[0]), false);
    assert.equal(written[0].startsWith("IDENTITY_CALLBACK_IGNORED verification=999IDENTITY_CALLBACK_IGNORED verification=19"), true);
    assert.deepEqual(world.carrierLog, [], "NEGATIVE CONTROL: nothing anybody posts is kept");
    assert.deepEqual(changed, []);
    assert.equal(world.numbers.find((one) => one.uuid === "did-mine").verification_status, undefined);
});

test("Z4: if the verification cannot be looked up, the callback is treated as naming nothing of ours", async () => {
    const { call, changed } = identityWorld();
    world.identityLookupFails = new Error("connection lost");
    const out = await call("assignDidToIdentityCallBack", { auth: undefined, body: { address_verification_id: "19", status: "Approved" } });
    assert.deepEqual([out.statusCode, message(out)], [200, "callback recived"]);
    assert.deepEqual([world.carrierLog, changed], [[], []]);
});

test("Z4: the carrier's answer about a verification this platform started is acted on and kept, as before", async () => {
    const { call, changed } = identityWorld();
    const out = await call("assignDidToIdentityCallBack", { auth: undefined, body: { address_verification_id: "19", status: "Approved", reject_reason: null } });
    assert.deepEqual([out.statusCode, message(out)], [200, "callback recived"]);
    assert.deepEqual(changed, [["verification", "update", COLLEAGUE]]);
    assert.equal(world.numbers.find((one) => one.uuid === "did-mine").verification_status, "approved");
    assert.deepEqual(world.carrierLog.map((entry) => [entry.action, entry.success, entry.response_payload.address_verification_id]), [["Assign did CallBack", true, "19"]]);
});

/* =============================================================================
 * SR5. The interactive API documents are served only when asked for by name
 * ========================================================================== */

test("SR5: /api-docs is mounted only when SWAGGER_PUBLIC=true - whatever ENVIRONMENT is, or is not", () => {
    const source = fs.readFileSync(at("app.js"), "utf8");
    const mounts = source.match(/app\.use\("\/api-docs"/g) || [];
    assert.equal(mounts.length, 1, "the documents are mounted in one place");
    const found = /\n    if \(([^\n]+(?:\n        [^\n]+)*)\) \{\n        app\.use\("\/api-docs"/.exec(source);
    assert.ok(found, "the mount is inside one condition");
    const served = (env) => Boolean(new Function("process", `return (${found[1]});`)({ env }));
    for (const env of [{}, { ENVIRONMENT: "" }, { ENVIRONMENT: "development" }, { ENVIRONMENT: "staging" }, { ENVIRONMENT: "production" }, { ENVIRONMENT: "prod" },
        { SWAGGER_PUBLIC: "" }, { SWAGGER_PUBLIC: "false" }, { SWAGGER_PUBLIC: "1" }, { SWAGGER_PUBLIC: "yes" }, { ENVIRONMENT: "", SWAGGER_PUBLIC: "0" }]) {
        assert.equal(served(env), false, `NEGATIVE CONTROL: not served with ${JSON.stringify(env)}`);
    }
    for (const env of [{ SWAGGER_PUBLIC: "true" }, { SWAGGER_PUBLIC: "TRUE" }, { SWAGGER_PUBLIC: " true " }, { ENVIRONMENT: "production", SWAGGER_PUBLIC: "true" }]) {
        assert.equal(served(env), true, `served with ${JSON.stringify(env)}`);
    }
});
