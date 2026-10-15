/* What the second round of the back-office API closes - on default-api's own
 * files, loaded from a dist/ tree:
 *
 *   BACK_OFFICE_DIST=/path/to/dist node --test test/patched-exposure.test.cjs
 *       the tree WITH this patch: each answer must be clean
 *
 *   BACK_OFFICE_DIST=/path/to/dist BACK_OFFICE_2_CONTROL=1 node --test test/patched-exposure.test.cjs
 *       THE NEGATIVE CONTROL: the tree as it is BEFORE this patch (the first
 *       back-office patch, and nothing of this one in the three files it
 *       edits). The same requests are made, and each must show the fault - so
 *       that "clean" above is this patch's doing, and these tests can tell.
 *
 * Real, from the tree under test: controllers/Admin/CompanyController (the
 * company record), controllers/Admin/Admin (the sign-in), middlewares/
 * AdminMiddleware (the guard), routers/Admin/companyRoute - driven over HTTP
 * on this machine, through express itself.
 *
 * Stand-ins (../../back-office-api/test/world.cjs): the tables, and the two
 * administrators there are - each with the whole of their row, the hash of
 * the password included.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const W = require("../../back-office-api/test/world.cjs");
const { world, reset, at, stub, withEnv, allLines, catchErrors, STAFF, COMPANY, ADMIN, PLAN } = W;

const CONTROL = process.env.BACK_OFFICE_2_CONTROL === "1";
const express = require(require.resolve("express", { paths: [W.DIST] }));
const jwt = require(require.resolve("jsonwebtoken", { paths: [W.DIST] }));
const SECRET = "made-up-signing-secret-for-this-test";

for (const rel of ["services/SummaryLogsService.js", "services/DidwwService.js"]) { try { stub(rel, {}); } catch (missing) { /* not every tree has it */ } }
stub("services/CaptchaService.js", { CaptchaService: { validateRequest: async () => true } });
/* The password is checked and the session made by default-api's own helper;
   here, a password is right when it is "the right password". */
Object.assign(require(at("helpers/authHelper.js")), {
    validatePassword: async (given) => given === "the right password",
    generateToken: (claims) => jwt.sign(claims, SECRET),
});
const B = require(at("helpers/backOffice.js"));
const guard = require(at("middlewares/AdminMiddleware.js")).default;
const companyRoute = require(at("routers/Admin/companyRoute.js")).default;
const AdminController = require(at("controllers/Admin/Admin.js")).default;
const main = new AdminController();

/* The company's row as the model answers it: EVERY column - which is what the
   back office was handed. */
const WHOLE_ROW = () => ({
    id: 412, uuid: COMPANY, name: "Acme", db_name: "mcm_acme_4f2a", plan_uuid: PLAN, plan_duration: 1, plan_start_date: "2026-09-05", plan_expiration_date: "2026-11-04",
    is_trial: "N", plan_status: "ACTIVE", amount: "113.885", address: "1 Test St", city: "Columbus", state: "OH", country: "US", postal_code: "43004",
    address_proofs: "[\"proofs/address-77.pdf\"]", identity_proofs: "[\"proofs/passport-77.jpg\"]", licenses: 4, call_duration: 100, call_duration_used: 3, extra_storage_space: 5, used_storage: 12,
    credits: "0.0000", allow_country: [{ country_code_iso2: "US" }], purchase_plan_detail: { plan_uuid: PLAN, original_price: 18 }, plan_features: { plan_features: { video: { IS_SHOW: true } } },
    plan_features_temp: { plan_features: { video: { IS_SHOW: false } } }, stripe_token: "cus_Qx7LiveLooking", payment_status: 1, db_status: 1, email_verified: true, payment_verified: true, free_did: false,
    website_uuid: W.ORG, created_at: "2026-09-05T10:00:00.000Z", updated_at: "2026-10-02T12:43:44.000Z", deleted_at: null,
    did_count: 3, members_count: 4, plan: { uuid: PLAN, plan_name: "Standard", free_storage: 10, per_gb_price: "0.50" },
});
const SECRETS = ["cus_Qx7LiveLooking", "mcm_acme_4f2a", "plan_features_temp", "proofs/address-77.pdf", "proofs/passport-77.jpg", "\"id\":412"];
{
    const Company = require(at("models/Company.js")).default;
    const real = Company.findOne;
    Company.findOne = async (options = {}) => {
        /* the company-info read: by its uuid, with the two counts and the plan beside it */
        if (options.include && options.attributes && options.attributes.include) {
            world.bo.modelReads.push({ model: "Company", options });
            return options.where.uuid === COMPANY ? { toJSON: WHOLE_ROW } : null;
        }
        return real(options);
    };
}

const app = express();
app.use(express.json());
/* as routers/Admin/index.js has them: the company router with no guard at the mount (each route carries its own), and the sign-in */
app.use("/api/admin/company", companyRoute);
app.post("/api/admin/login", catchErrors(main.login));
app.get("/guarded", guard, (req, res) => res.status(200).json({ through: true, uuid: req.auth.uuid }));

let server;
let origin;
test.before(async () => {
    await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { await new Promise((resolve) => server.close(resolve)); });

const ask = async (method, route, { token, body } = {}) => {
    const answer = await fetch(`${origin}${route}`, {
        method,
        headers: Object.assign({ "Content-Type": "application/json" }, token === undefined ? {} : { Authorization: token }),
        body: method === "GET" ? undefined : JSON.stringify(body === undefined ? {} : body),
    });
    const text = await answer.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (notJson) { parsed = null; }
    return { status: answer.status, body: parsed, text };
};
const session = (claims, secret = SECRET) => `Bearer ${jwt.sign(claims, secret)}`;
const run = (work) => withEnv({ JWT_SECRET: SECRET }, work);
const named = (text) => (CONTROL ? `THE CONTROL, on the tree before this patch: ${text}` : text);

/* =============================================================================
 * GET /api/admin/company/info/:uuid
 * ========================================================================== */

test(named(CONTROL
    ? "the company record carries the payment provider's customer id, the name of the company's database, its internal id, its other feature tree and its proofs"
    : "the company record is the fields the back office's screens read, by name - and nothing else of the company's row"), async () => {
    await run(async () => {
        reset();
        const out = await ask("GET", `/api/admin/company/info/${COMPANY}`, { token: session({ uuid: STAFF }) });
        assert.equal(out.status, 200);
        const record = out.body.data.result;
        if (CONTROL) {
            for (const secret of SECRETS) assert.equal(out.text.includes(secret), true, `the answer carries ${secret}`);
            for (const field of ["stripe_token", "db_name", "plan_features_temp", "id", "address_proofs", "identity_proofs"]) assert.equal(field in record, true, field);
            return;
        }
        /* THE ANSWER, as the back office is given it */
        assert.deepEqual(out.body, { success: true, data: { message: "Success", result: {
            uuid: COMPANY, name: "Acme", address: "1 Test St", city: "Columbus", state: "OH", country: "US", postal_code: "43004",
            plan_uuid: PLAN, plan_duration: 1, plan_start_date: "2026-09-05", plan_expiration_date: "2026-11-04", plan_status: "ACTIVE", is_trial: "N",
            licenses: 4, amount: "113.885", extra_storage_space: 5, did_count: 3, members_count: 4,
            created_at: "2026-09-05T10:00:00.000Z", email_verified: true, payment_verified: true, free_did: false,
            plan: { uuid: PLAN, plan_name: "Standard", free_storage: 10, per_gb_price: "0.50" },
        } } });
        for (const secret of SECRETS) assert.equal(out.text.includes(secret), false, `the answer does not carry ${secret}`);
        for (const field of ["stripe_token", "db_name", "plan_features_temp", "plan_features", "id", "address_proofs", "identity_proofs", "website_uuid", "purchase_plan_detail"]) assert.equal(field in record, false, field);
        assert.deepEqual(Object.keys(record), [...B.COMPANY_INFO_FIELDS, "plan"]);
        /* every value is the row's own: nothing was reshaped on the way */
        const row = WHOLE_ROW();
        for (const field of B.COMPANY_INFO_FIELDS) assert.deepEqual(record[field], row[field], field);
    });
});

test(named("the company record is still the administrator's alone, and a company that is not there is still said so"), async () => {
    await run(async () => {
        reset();
        for (const token of [undefined, "Bearer not-a-token", session({ uuid: ADMIN, company_uuid: COMPANY, role: "ADMIN" }), session({ uuid: STAFF }, "another-secret")]) {
            const out = await ask("GET", `/api/admin/company/info/${COMPANY}`, { token });
            assert.equal(out.status, 401);
            assert.equal(out.text.includes("Acme"), false);
        }
        assert.equal(world.bo.modelReads.filter((read) => read.model === "Company").length, 0, "nothing was read for any of them");
        const none = await ask("GET", "/api/admin/company/info/c0000000-0000-4000-8000-0000000000ff", { token: session({ uuid: STAFF }) });
        assert.deepEqual([none.status, none.body], [422, { success: false, message: "Company not found" }]);
    });
});

if (!CONTROL) {
    /* The back-office portal's source, to read its screens again. EVERY source
       there is is read: BACK_OFFICE_PORTAL_SRC when it is set (one directory,
       or several with ":" between them); otherwise admin-portal/src of this
       checkout, of the back-office integration worktree, and the source of
       the build that is deployed on this server - each one that exists. Which
       were read is said in the test's output. */
    const PORTALS = [...new Set((process.env.BACK_OFFICE_PORTAL_SRC
        ? process.env.BACK_OFFICE_PORTAL_SRC.split(path.delimiter)
        : [path.join(__dirname, "..", "..", "..", "..", "admin-portal", "src"), "/root/UCAAS/worktrees/695-admin-int/admin-portal/src", "/home/admin-portal-695/src"]
    ).filter((dir) => dir && fs.existsSync(dir)).map((dir) => fs.realpathSync(dir)))];
    const screensOf = (portal) => {
        const read = new Set();
        const callers = [];
        const walk = (dir) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) { if (entry.name !== "node_modules") walk(full); }
                else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name)) {
                    const src = fs.readFileSync(full, "utf8");
                    if (/getCompanyInfo\(/.test(src) && !/export const getCompanyInfo/.test(src)) callers.push(path.relative(portal, full));
                    /* a screen handed the record reads it as `companyInfo.<field>` */
                    for (const hit of src.matchAll(/companyInfo\??\.([A-Za-z_]+)(?:\??\.([A-Za-z_]+))?/g)) read.add(hit[1] === "plan" && hit[2] ? `plan.${hit[2]}` : hit[1]);
                    /* Plan Details, when the overview is not there, falls back to the record */
                    const fallback = /overviewFromCompanyRecord = [\s\S]*?\n\};/.exec(src);
                    if (fallback) {
                        for (const hit of fallback[0].matchAll(/\bcompany\.([a-z_]+)/g)) read.add(hit[1]);
                        for (const hit of fallback[0].matchAll(/\bplan\.([a-z_]+)/g)) read.add(`plan.${hit[1]}`);
                    }
                }
            }
        };
        walk(portal);
        /* THE RECORD HANDED ON UNDER OTHER NAMES. The company's layout hands
           the record to its header as `info`; the header works out the status
           and the period from it and opens the Manage drawer with it as the
           drawer's `company`, whose identity block reads it again
           (companyFacts). None of those say `companyInfo.` - the first cut of
           this test missed them, and with them "customer since", the verified
           marks and "Registration pending". Each place is read where this
           portal has it: the whole file, or the one function named. */
        const handed = [];
        for (const [rel, body, name] of HANDED_ON) {
            const full = path.join(portal, rel);
            if (!fs.existsSync(full)) continue;
            const src = fs.readFileSync(full, "utf8");
            const part = body ? (body.exec(src) || [""])[0] : src;
            if (!part) continue;
            handed.push(body ? `${rel} (${/export const (\w+)/.exec(part)[1]})` : rel);
            for (const hit of part.matchAll(new RegExp(`\\b${name}\\??\\.([A-Za-z_]+)(?:\\??\\.([A-Za-z_]+))?`, "g"))) read.add(hit[1] === "plan" && hit[2] ? `plan.${hit[2]}` : hit[1]);
        }
        return { read, callers, handed };
    };
    /* Where the record is read under another name: [file under src/, the one
       function to read (or the whole file), the name it has there]. */
    const HANDED_ON = [
        ["components/UserInfo/Layout/CompanyHeader.tsx", null, "info"],
        ["components/Company/ManageCompanyDrawer.tsx", null, "company"],
        ["components/Company/companyIdentity.ts", /export const companyFacts = [\s\S]*?\n\};/, "company"],
        ["components/Company/companyStatus.ts", /export const companyStatus = [\s\S]*?\n\};/, "company"],
        ["components/Company/companyRow.ts", /export const isRegistrationPending = [\s\S]*?;\n/, "row"],
        ["components/Company/companyRow.ts", /export const statusWords = [\s\S]*?\n\};/, "row"],
        ["components/Company/companyRow.ts", /export const periodOf = [\s\S]*?\n\};/, "row"],
    ];
    test("every field a back-office screen reads off the company record is still answered - the portal's screens, read again in every source there is", { skip: PORTALS.length ? false : "no back-office portal source here (set BACK_OFFICE_PORTAL_SRC): the lists in helpers/backOffice stand as written" }, (t) => {
        /* what the screens ask for and the row never had: undefined before, undefined now */
        const NEVER_THERE = ["phone", "email", "account_number", "users", "sms", "cost", "plan.monthly_cost", "plan.cloud_space_amount", "plan"];
        for (const portal of PORTALS) {
            const { read, callers, handed } = screensOf(portal);
            t.diagnostic(`the portal's screens were read in ${portal}: ${read.size} fields of the company record`);
            t.diagnostic(`  and where it is handed on: ${handed.length ? handed.join(", ") : "none of those places is in this source"}`);
            /* ONE place asks for the record - the company's layout - and hands it to the screens under it */
            assert.deepEqual(callers, ["components/UserInfo/Layout/index.tsx"], portal);
            const missing = [...read].filter((field) => !NEVER_THERE.includes(field)).filter((field) => (field.startsWith("plan.") ? !B.COMPANY_INFO_PLAN_FIELDS.includes(field.slice(5)) : !B.COMPANY_INFO_FIELDS.includes(field)));
            assert.deepEqual(missing, [], `${portal}: a screen reads a field of the company record that helpers/backOffice.COMPANY_INFO_FIELDS does not answer`);
            assert.equal(read.has("name") && read.has("plan_uuid") && read.has("plan.plan_name"), true, `${portal}: the screens were found`);
            /* no screen reads a proof, or anything that was taken out */
            for (const gone of ["address_proofs", "identity_proofs", "stripe_token", "db_name", "plan_features_temp", "id"]) assert.equal(read.has(gone), false, `${portal}: ${gone}`);
        }
    });
}

/* =============================================================================
 * POST /api/admin/login
 * ========================================================================== */

const HASH = /\$2b\$10\$hashOf/;

test(named(CONTROL
    ? "the sign-in answers the administrator's row WITH the hash of their password"
    : "the sign-in answers the administrator without the hash of their password - the seven other fields, as they were"), async () => {
    await run(async () => {
        reset();
        let out;
        await allLines(async () => { out = await ask("POST", "/api/admin/login", { body: { email: "ops@example.com", password: "the right password" } }); });
        assert.equal(out.status, 200);
        const { auth, token } = out.body.data.result;
        /* the session is the same session either way: it names the administrator, and the guard lets it through */
        assert.equal(jwt.verify(token, SECRET).uuid, STAFF);
        assert.equal((await ask("GET", "/guarded", { token: `Bearer ${token}` })).status, 200);
        if (CONTROL) {
            assert.match(String(auth.password), HASH, "the hash is in the answer");
            assert.equal(HASH.test(out.text), true);
            return;
        }
        /* THE ANSWER, as the portal is given it (and keeps in the browser) */
        assert.deepEqual(auth, { uuid: STAFF, name: "Ops", email: "ops@example.com", phone: "+12125550001", role: "SA", access_permissions: { plans: true }, profile: null });
        assert.equal("password" in auth, false);
        assert.equal(HASH.test(out.text), false, "nowhere in the answer");
        assert.equal(/password/i.test(out.text), false);
        assert.deepEqual(Object.keys(out.body.data.result), ["auth", "token"]);
    });
});

test(named("a sign-in that fails says what it said, and answers nothing of anybody's row"), async () => {
    await run(async () => {
        reset();
        let wrong;
        let nobody;
        let empty;
        await allLines(async () => {
            wrong = await ask("POST", "/api/admin/login", { body: { email: "ops@example.com", password: "not it" } });
            nobody = await ask("POST", "/api/admin/login", { body: { email: "nobody@example.com", password: "the right password" } });
            empty = await ask("POST", "/api/admin/login", { body: {} });
        });
        for (const out of [wrong, nobody, empty]) {
            assert.equal(out.status, 422);
            assert.equal(out.body.success, false);
            assert.equal(HASH.test(out.text), false);
            assert.equal("data" in out.body, false);
        }
        assert.equal(nobody.body.message, "Email doesn't exist.");
        assert.equal(empty.body.message, "Email is a required field.");
    });
});

if (!CONTROL) {
    test("the administrator's row is answered by nothing else: two files read the `admins` table - the sign-in and the guard - and the sign-in's answer does not depend on any other file", () => {
        const readers = [];
        const walk = (dir) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) { if (entry.name !== "logs") walk(full); }
                else if (entry.name.endsWith(".js") && /models\/Admin\/Admin"\)/.test(fs.readFileSync(full, "utf8"))) readers.push(path.relative(W.DIST, full));
            }
        };
        walk(W.DIST);
        /* The Stripe test/live switch (MCM_STRIPE_MODES_V2, installed 14 Oct)
           reads the row too - to check the administrator's password again
           before a switch - and answers a yes or a no: its one lookup asks for
           the uuid and the hash and nothing else, and what it found goes no
           further than that yes or no. On a tree without it, the two files. */
        const STRIPE = "controllers/Admin/StripeModesController.js";
        const expected = ["controllers/Admin/Admin.js", "middlewares/AdminMiddleware.js"];
        if (readers.includes(STRIPE)) {
            const stripe = fs.readFileSync(at(STRIPE), "utf8");
            assert.equal(stripe.includes("MCM_STRIPE_MODES_V2"), true, `${STRIPE} is the Stripe-modes patch's file`);
            const lookups = [...stripe.matchAll(/models\/Admin\/Admin"\)/g)].length;
            assert.equal(lookups, 1, `${STRIPE}: one place reads the table`);
            const check = /const passwordOk = async \(req, password\) => \{[\s\S]*?\n\};/.exec(stripe);
            assert.notEqual(check, null, `${STRIPE}: the table is read inside passwordOk`);
            assert.equal(check[0].includes('models/Admin/Admin")'), true, `${STRIPE}: and only there`);
            assert.match(check[0], /Admin\.findOne\(\{ where: \{ uuid: [^}]*\}, attributes: \["uuid", "password"\] \}\)/, `${STRIPE}: the uuid and the hash, nothing else`);
            assert.match(check[0], /return Boolean\(admin && admin\.password && \(await validatePassword\(String\(password\), admin\.password\)\)\);/, `${STRIPE}: a yes or a no`);
            assert.equal(/\b(res|response)\b|send(Success|Error)|json\(/.test(check[0]), false, `${STRIPE}: passwordOk answers nobody itself`);
            expected.push(STRIPE);
        }
        assert.deepEqual(readers.sort(), expected.sort());
        const src = fs.readFileSync(at("controllers/Admin/Admin.js"), "utf8");
        assert.equal(src.includes("auth: model.dataValues,"), false, "the whole row is not what is answered");
        assert.equal(/model\.dataValues\.password/.test(src), false);
        /* the edit calls no helper: nothing else can stop an administrator signing in */
        const edit = src.slice(src.indexOf("/*MCM_BACK_OFFICE_API_V2*/"), src.indexOf("token: (0, authHelper_1.generateToken)"));
        assert.equal(/require\(/.test(edit), false);
        /* and `admins` has no other secret column than the one left out */
        const columns = [...fs.readFileSync(at("models/Admin/Admin.js"), "utf8").matchAll(/^    ([a-zA-Z_]+): \{$/gm)].map((found) => found[1]);
        assert.deepEqual(columns.filter((column) => /pass|secret|token|otp|reset|salt|key/i.test(column)), ["password"]);
    });
}

/* =============================================================================
 * The administrator's guard: a session that names nobody
 * ========================================================================== */

const NAMES_NOBODY = [
    ["no uuid at all", {}],
    ["no uuid, other claims", { company_uuid: COMPANY, role: "ADMIN" }],
    ["uuid: null", { uuid: null }],
    ["uuid: a figure", { uuid: 7 }],
    ["uuid: empty", { uuid: "" }],
    ["uuid: spaces", { uuid: "   " }],
    ["uuid: a list", { uuid: [STAFF] }],
    ["uuid: an operator", { uuid: { ne: null } }],
    ["uuid: true", { uuid: true }],
];

test(named(CONTROL
    ? "a session that carries no uuid is answered 500 with the database library's words, and one that carries `uuid: null` is looked up as it is"
    : "NEGATIVE CONTROL: a session that names nobody - no uuid, or one that is not text - is not a session (401), and the `admins` table is not asked about it"), async () => {
    await run(async () => {
        if (CONTROL) {
            reset();
            let out;
            await allLines(async () => { out = await ask("GET", "/guarded", { token: session({ company_uuid: COMPANY }) }); });
            assert.equal(out.status, 500);
            assert.match(out.body.message, /^Unauthorized #4: WHERE parameter "uuid" has invalid "undefined" value$/, "the library's own words are answered");
            reset();
            await ask("GET", "/guarded", { token: session({ uuid: null }) });
            assert.deepEqual(world.bo.adminLookups.map((lookup) => lookup.where), [{ uuid: null }], "the table is asked for the row whose uuid is NULL");
            return;
        }
        for (const [name, claims] of NAMES_NOBODY) {
            reset();
            let out;
            const said = await allLines(async () => { out = await ask("GET", "/guarded", { token: session(claims) }); });
            assert.deepEqual([out.status, out.body], [401, { message: "Unauthorized #2: Un-authenticate or deleted User" }], name);
            assert.deepEqual(world.bo.adminLookups, [], `${name}: the table was not asked`);
            assert.deepEqual(said, [], `${name}: and nothing went wrong`);
        }
    });
});

test(named("the guard is what it was for everybody else: no session, a tenant's, another signer's and an unknown id are 401; an administrator goes through"), async () => {
    await run(async () => {
        reset();
        assert.equal((await ask("GET", "/guarded")).status, 401);
        assert.equal((await ask("GET", "/guarded", { token: "Bearer" })).status, 401);
        assert.equal((await ask("GET", "/guarded", { token: "Bearer not-a-token" })).status, 401);
        assert.equal((await ask("GET", "/guarded", { token: session({ uuid: ADMIN, company_uuid: COMPANY, role: "ADMIN" }) })).status, 401);
        assert.equal((await ask("GET", "/guarded", { token: session({ uuid: STAFF }, "another-secret") })).status, 401);
        assert.equal((await ask("GET", "/guarded", { token: session({ uuid: "a0000000-0000-4000-8000-000000000000" }) })).status, 401);
        world.bo.adminLookups = [];
        const through = await ask("GET", "/guarded", { token: session({ uuid: STAFF }) });
        assert.deepEqual([through.status, through.body], [200, { through: true, uuid: STAFF }]);
        assert.deepEqual(world.bo.adminLookups.map((lookup) => lookup.where), [{ uuid: STAFF }], "one lookup, by the uuid the session names");
        assert.equal((await ask("GET", "/guarded", { token: session({ uuid: W.OTHER_STAFF }) })).status, 200);
    });
});

if (!CONTROL) {
    test("the three files this patch edits say which cut wrote them, under whatever stamps they carried; and the four helpers are the first patch's own files as they stand", () => {
        for (const rel of ["controllers/Admin/CompanyController.js", "controllers/Admin/Admin.js", "middlewares/AdminMiddleware.js"]) {
            const src = fs.readFileSync(at(rel), "utf8");
            assert.equal(src.split("/*MCM_BACK_OFFICE_API_V2*/").length - 1, 1, `${rel}: one edit`);
            assert.match(src, /\/\*MCM_BACK_OFFICE_API_2_CUT [0-9a-f]{12}\*\/\n$/, rel);
        }
        const source = path.join(__dirname, "..", "..", "back-office-api");
        for (const [name, rel] of [["backOffice.js", "helpers/backOffice.js"], ["backOfficeStore.js", "helpers/backOfficeStore.js"], ["BackOfficeController.js", "controllers/Admin/BackOfficeController.js"], ["faxLinesRoute.js", "routers/Admin/faxLinesRoute.js"]]) {
            assert.equal(fs.readFileSync(at(rel), "utf8"), fs.readFileSync(path.join(source, name), "utf8"), rel);
            assert.equal(fs.readFileSync(at(rel), "utf8").includes("MCM_BACK_OFFICE_API_V2"), true, rel);
        }
    });
}
