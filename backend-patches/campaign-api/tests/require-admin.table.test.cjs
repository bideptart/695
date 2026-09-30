#!/usr/bin/env node
/*
 * CC-5 - behavioural table for campaign-api's Auth + RequireAdmin chain.
 *
 * It does NOT re-type the guard. It lifts the REAL compiled Auth, RequireAdmin
 * and HttpException modules out of a bundle you point it at, chains them in the
 * order the routes chain them, and drives the chain over real HTTP.
 *
 *   node require-admin.table.test.cjs <bundle> [vulnerable bundle]
 *
 * THE ORDER MATTERS AND IS THE WHOLE POINT OF THIS TABLE.
 * All three routes that use RequireAdmin mount it like this:
 *
 *   router.post(`${path}active/list`,        Auth, Validator(schema,'body'), RequireAdmin, handler)
 *   router.post(`${path}queue/callbacks/cancel`, Auth, Validator(...),       RequireAdmin, handler)
 *   router.post(`${path}queue/member/state`,     Auth, Validator(...),       RequireAdmin, handler)
 *
 * Auth builds req.user.role FROM the x-user-role header. So with Auth in front,
 * `req.user?.role` and `req.headers["x-user-role"]` are the same byte, and the
 * fallback CC-5 removes is dead code. The only row where the two versions differ
 * is the one with NO Auth in front - which is why this table mounts the guard
 * both ways, and why the honest description of CC-5 is "hygiene", not "a hole".
 *
 * The Joi Validator that sits between Auth and RequireAdmin on the real routes is
 * deliberately NOT modelled here: this tests the guard, not the route. Its
 * absence is why every refusal below is 403 and never 422. The verify script
 * that hits the real service DOES account for it - see
 * tests/verify-require-admin-header-fallback.sh, which sends a body each schema
 * accepts so the request cannot die at validation the way the first Q-2
 * verification run did.
 */

const fs = require("fs");
const http = require("http");

const TAGS = {
    auth: "webpack://mycountrymobile-campaign-api/./src/middleware/Auth.ts",
    guard: "webpack://mycountrymobile-campaign-api/./src/middleware/RequireAdmin.ts",
    httpx: "webpack://mycountrymobile-campaign-api/./src/exceptions/HttpException.ts",
};

function decodeJsString(text) {
    const rev = { "\\": "\\", '"': '"', n: "\n", r: "\r", t: "\t" };
    let out = "";
    for (let i = 0; i < text.length; i++) {
        if (text[i] === "\\" && rev[text[i + 1]] !== undefined) {
            out += rev[text[i + 1]];
            i++;
        } else {
            out += text[i];
        }
    }
    return out;
}

function moduleBody(lines, tag, bundlePath) {
    const hits = lines.filter((l) => l.startsWith('eval("') && l.includes(tag));
    if (hits.length !== 1) {
        throw new Error(`expected one module line for ${tag} in ${bundlePath}, found ${hits.length}`);
    }
    return decodeJsString(hits[0].slice('eval("'.length, -'");'.length));
}

function loadChain(bundlePath) {
    const lines = fs.readFileSync(bundlePath, "utf8").split("\n");
    const cache = {};
    const webpackRequire = (id) => {
        if (id.includes("HttpException")) return cache.httpx;
        throw new Error("unexpected __webpack_require__: " + id);
    };
    cache.httpx = {};
    // eslint-disable-next-line no-new-func
    new Function("exports", moduleBody(lines, TAGS.httpx, bundlePath))(cache.httpx);

    const authEx = {};
    // eslint-disable-next-line no-new-func
    new Function("exports", "__webpack_require__", moduleBody(lines, TAGS.auth, bundlePath))(
        authEx,
        webpackRequire
    );
    const guardEx = {};
    // eslint-disable-next-line no-new-func
    new Function("exports", "__webpack_require__", moduleBody(lines, TAGS.guard, bundlePath))(
        guardEx,
        webpackRequire
    );
    if (typeof authEx.Auth !== "function" || typeof guardEx.RequireAdmin !== "function") {
        throw new Error(`${bundlePath} did not export Auth and RequireAdmin as functions`);
    }
    return { Auth: authEx.Auth, RequireAdmin: guardEx.RequireAdmin };
}

/* express's res.status().json(); the guard and HttpException use nothing else. */
function shimRes(res) {
    res.status = function (code) {
        res.statusCode = code;
        return res;
    };
    res.json = function (obj) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(obj));
        return res;
    };
    return res;
}

function serve({ Auth, RequireAdmin, withAuth }) {
    return new Promise((resolve) => {
        const server = http.createServer(async (req, res) => {
            shimRes(res);
            const done = () => res.status(200).json({ reached_handler: true });
            if (withAuth) {
                await Auth(req, res, () => RequireAdmin(req, res, done));
            } else {
                RequireAdmin(req, res, done);
            }
        });
        server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
    });
}

function post(port, headers) {
    return new Promise((resolve) => {
        const req = http.request(
            { host: "127.0.0.1", port, path: "/campaign/active/list", method: "POST", headers },
            (res) => {
                let body = "";
                res.on("data", (d) => (body += d));
                res.on("end", () => resolve({ status: res.statusCode, body }));
            }
        );
        req.on("error", (e) => resolve({ status: 0, body: String(e.code || e.message) }));
        req.end("{}");
    });
}

const FULL = (role) => ({
    "x-db-name": "zz_test_tenant",
    "x-user-company_uuid": "zz-company",
    "x-user-user_uuid": "zz-user",
    "x-user-role": role,
    "content-type": "application/json",
});

/* [label, withAuth, headers, expected patched, expected vulnerable, note] */
function cases() {
    return [
        ["Auth + role ADMIN", true, FULL("ADMIN"), 200, 200, "CONTROL - the admin path must keep working"],
        ["Auth + role AGENT", true, FULL("AGENT"), 403, 403, "attack"],
        ["Auth + role SUB-ADMIN", true, FULL("SUB-ADMIN"), 403, 403, "attack"],
        ["Auth + role MANAGER", true, FULL("MANAGER"), 403, 403, "attack"],
        ["Auth + role 'admin' lower case", true, FULL("admin"), 403, 403, "must NOT be widened"],
        [
            "Auth, x-db-name missing",
            true,
            (() => {
                const h = FULL("ADMIN");
                delete h["x-db-name"];
                return h;
            })(),
            401,
            401,
            "Auth refuses first - the guard is never reached",
        ],
        [
            "NO Auth, only x-user-role: ADMIN",
            false,
            { "x-user-role": "ADMIN", "content-type": "application/json" },
            403,
            200,
            "HOLE - the one row the two versions differ on",
        ],
        [
            "NO Auth, no headers at all",
            false,
            { "content-type": "application/json" },
            403,
            403,
            "control - both refuse",
        ],
    ];
}

async function runTable(bundlePath, which) {
    const { Auth, RequireAdmin } = loadChain(bundlePath);
    const rows = [];
    let pass = 0;
    let fail = 0;
    let holesAdmitted = 0;
    for (const [label, withAuth, headers, wantNew, wantOld, note] of cases()) {
        const { server, port } = await serve({ Auth, RequireAdmin, withAuth });
        const want = which === "patched" ? wantNew : wantOld;
        const got = await post(port, headers);
        await new Promise((r) => server.close(r));
        const ok = got.status === want;
        if (which === "vulnerable" && note.startsWith("HOLE") && got.status === 200) holesAdmitted++;
        rows.push([ok ? "pass" : "FAIL", label, `want ${want}, got ${got.status}`, note]);
        if (ok) pass++;
        else fail++;
    }
    return { rows, pass, fail, holesAdmitted };
}

(async () => {
    const bundle = process.argv[2];
    const vulnerable = process.argv[3];
    if (!bundle) {
        console.error("usage: node require-admin.table.test.cjs <bundle> [vulnerable bundle]");
        process.exit(2);
    }

    const show = (r) => {
        for (const [st, l, d, note] of r.rows) {
            console.log(`  ${st.padEnd(4)}  ${l.padEnd(34)} ${d.padEnd(18)} ${note}`);
        }
        console.log(`  -> ${r.pass} passed, ${r.fail} failed`);
    };

    console.log("=== the guard as it should behave (no header fallback) ===");
    const a = await runTable(bundle, "patched");
    show(a);

    let b = null;
    if (vulnerable) {
        console.log(
            "\n=== DISCRIMINATION CHECK against a bundle that still has the fallback ===\n" +
                "    The row marked HOLE must be ADMITTED (200) here. If it is not, this\n" +
                "    table cannot tell the two versions apart and proves nothing."
        );
        b = await runTable(vulnerable, "vulnerable");
        show(b);
        const wantHoles = cases().filter((c) => c[5].startsWith("HOLE")).length;
        console.log(
            `  -> holes admitted by the old guard: ${b.holesAdmitted} of ${wantHoles}` +
                (b.holesAdmitted === wantHoles ? "  (the table discriminates)" : "  (IT DOES NOT)")
        );
        if (b.holesAdmitted !== wantHoles) b.fail += 1;
    } else {
        console.log(
            "\n!! No vulnerable bundle given, so the discrimination check did NOT run.\n" +
                "!! A table of passes on its own does not prove anything about the fix."
        );
    }

    const failed = a.fail + (b ? b.fail : 0);
    console.log(`\nRESULT: ${failed === 0 ? "ALL PASSED" : failed + " FAILED"}`);
    console.log(
        "NOTE: only ONE row differs between the two versions, and it needs a route\n" +
            "      with no Auth in front. No such route exists in this bundle. That is\n" +
            "      why CC-5 is hygiene against a future rebuild, not a live hole."
    );
    process.exit(failed === 0 && vulnerable ? 0 : 1);
})();
