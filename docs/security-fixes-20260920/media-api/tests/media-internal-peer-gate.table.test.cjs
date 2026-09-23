#!/usr/bin/env node
/*
 * P0-5 - behavioural table for media-api's InternalServerCall gate.
 *
 * This does NOT re-type the gate. It lifts the REAL compiled middleware out of a
 * bundle you point it at, mounts it on a real HTTP server bound to 0.0.0.0, and
 * drives it over real TCP sockets from real source addresses. The thing under
 * test is therefore the bytes that would run on 181, and the peer address is a
 * real peer address rather than a mocked object - which matters, because a mock
 * is exactly how you would accidentally prove that a gate reading
 * `req.socket.remoteAddress` works when the deployed express never populates it.
 *
 *   node media-internal-peer-gate.table.test.cjs <patched bundle> [unpatched bundle]
 *
 * Give it the unpatched bundle as a second argument and it re-runs the same table
 * against the OLD gate and requires the attacks to be ADMITTED there. That is the
 * discrimination check: without it, a table of passes might only mean the test is
 * blind.
 */

const fs = require("fs");
const http = require("http");
const os = require("os");

const MODULE_TAG = "webpack://callmama-media-api/./src/middleware/InternalServerCall.ts";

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

/* Pull the gate out of the webpack bundle exactly as node would evaluate it. */
function loadGate(bundlePath) {
    const lines = fs.readFileSync(bundlePath, "utf8").split("\n");
    const hits = lines.filter((l) => l.startsWith('eval("') && l.includes(MODULE_TAG));
    if (hits.length !== 1) {
        throw new Error(
            `expected exactly one module line for InternalServerCall in ${bundlePath}, found ${hits.length}`
        );
    }
    const line = hits[0];
    const body = decodeJsString(line.slice('eval("'.length, -'");'.length));
    const exportsObj = {};
    // eslint-disable-next-line no-new-func
    new Function("exports", body)(exportsObj);
    const gate = exportsObj["default"];
    if (typeof gate !== "function") {
        throw new Error(`the module in ${bundlePath} did not export a middleware function`);
    }
    return { gate, body };
}

/* The gate calls res.status(403).json({...}), which is express's response API and
   not node's. If a real express is resolvable (it is on 181:
   /var/www/prod/media-api/node_modules/express) the gate is mounted in a real
   express app, which is the highest-fidelity form of this test. Off that box
   there is no express, so the two methods the gate actually uses are shimmed -
   res.status(n) sets statusCode and returns res, res.json(o) sets the content
   type and ends - which is what express 4 does on this path. The script prints
   which of the two it used, so nobody has to guess. */
let expressMod = null;
for (const p of [
    "express",
    "/var/www/prod/media-api/node_modules/express",
    "/home/ucaas/UCAAS/mcm-repos/media-api/node_modules/express",
]) {
    try {
        expressMod = require(p);
        break;
    } catch (e) {
        /* try the next one */
    }
}

function serve(gate) {
    return new Promise((resolve) => {
        let server;
        if (expressMod) {
            const app = expressMod();
            app.use(gate);
            app.use((req, res) => res.status(200).json({ admitted: true }));
            server = http.createServer(app);
        } else {
            server = http.createServer((req, res) => {
                /* express's req.hostname getter: the Host header with any port
                   stripped. The OLD gate reads it, so the discrimination check
                   cannot run without it. */
                if (req.hostname === undefined) {
                    const h = String(req.headers.host || "");
                    Object.defineProperty(req, "hostname", {
                        value: h ? h.replace(/:\d+$/, "") : undefined,
                        configurable: true,
                    });
                }
                res.status = function (code) {
                    res.statusCode = code;
                    return res;
                };
                res.json = function (obj) {
                    res.setHeader("content-type", "application/json");
                    res.end(JSON.stringify(obj));
                    return res;
                };
                gate(req, res, () => res.status(200).json({ admitted: true }));
            });
        }
        /* bind dual-stack so both 127.0.0.1 and ::1 peers can be exercised */
        server.listen(0, () => resolve({ server, port: server.address().port }));
    });
}

function fetchOnce({ port, target, localAddress, host, family }) {
    return new Promise((resolve) => {
        const req = http.request(
            {
                host: target,
                port,
                path: "/api/v1/zzprobe-not-a-company/greeting/zzprobe.wav",
                method: "GET",
                headers: { Host: host },
                localAddress,
                family,
            },
            (res) => {
                res.resume();
                res.on("end", () => resolve({ status: res.statusCode }));
            }
        );
        req.on("error", (e) => resolve({ status: 0, error: e.code || e.message }));
        req.setTimeout(5000, () => {
            req.destroy();
            resolve({ status: 0, error: "TIMEOUT" });
        });
        req.end();
    });
}

/* A non-loopback address this machine actually owns, so the peer is genuinely
   not loopback. Without one, half this table cannot be run and the script says
   so rather than reporting a pass. */
function firstNonLoopbackV4() {
    for (const [, addrs] of Object.entries(os.networkInterfaces())) {
        for (const a of addrs || []) {
            if (a.family === "IPv4" && !a.internal) return a.address;
        }
    }
    return null;
}

/* Each case states BOTH expectations explicitly: what the patched gate must
   answer, and what the unpatched gate answers today. The rows marked HOLE are
   the ones this patch exists to close - if the unpatched run does not admit
   them, this test is blind and every pass above it is worthless. The rows where
   the two columns differ in the other direction (loopback with an odd Host) are
   the patch deliberately widening loopback: a process on the box is already
   fully trusted, and today's gate would refuse default-api if it were ever
   pointed at http://127.0.0.1:3005 instead of http://localhost:3005. */
function buildCases(nonLoopback) {
    const cases = [
        ["loopback 127.0.0.1, Host: localhost", "127.0.0.1", "127.0.0.1", "localhost", 4, 200, 200, ""],
        ["loopback 127.0.0.1, Host: 127.0.0.1:3005", "127.0.0.1", "127.0.0.1", "127.0.0.1:3005", 4, 200, 403, "widened"],
        ["loopback 127.0.0.1, Host: evil.example", "127.0.0.1", "127.0.0.1", "evil.example", 4, 200, 403, "widened"],
        ["loopback ::1, Host: localhost", "::1", "::1", "localhost", 6, 200, 200, ""],
    ];
    if (nonLoopback) {
        cases.push(
            [`peer ${nonLoopback}, Host: localhost`, nonLoopback, nonLoopback, "localhost", 4, 403, 200, "HOLE"],
            [`peer ${nonLoopback}, Host: localhost:5173`, nonLoopback, nonLoopback, "localhost:5173", 4, 403, 200, "HOLE"],
            [`peer ${nonLoopback}, Host: 10.0.20.7`, nonLoopback, nonLoopback, "10.0.20.7", 4, 403, 200, "HOLE"],
            [`peer ${nonLoopback}, Host: 10.0.10.4`, nonLoopback, nonLoopback, "10.0.10.4", 4, 403, 200, "HOLE"],
            [`peer ${nonLoopback}, Host: evil.example`, nonLoopback, nonLoopback, "evil.example", 4, 403, 403, "control"]
        );
    }
    return cases;
}

async function runTable(bundlePath, which, nonLoopback) {
    const { gate } = loadGate(bundlePath);
    const { server, port } = await serve(gate);
    const cases = buildCases(nonLoopback);

    let pass = 0;
    let fail = 0;
    let holesAdmitted = 0;
    const rows = [];
    for (const [label, target, localAddress, host, family, wantNew, wantOld, note] of cases) {
        const want = which === "patched" ? wantNew : wantOld;
        const got = await fetchOnce({ port, target, localAddress, host, family });
        if (got.status === 0) {
            rows.push(["SKIP", label, `could not connect (${got.error})`, note]);
            continue;
        }
        const ok = got.status === want;
        if (which === "unpatched" && note === "HOLE" && got.status === 200) holesAdmitted++;
        rows.push([ok ? "pass" : "FAIL", label, `want ${want}, got ${got.status}`, note]);
        if (ok) pass++;
        else fail++;
    }
    await new Promise((r) => server.close(r));
    return { pass, fail, rows, holesAdmitted };
}

(async () => {
    const patched = process.argv[2];
    const unpatched = process.argv[3];
    if (!patched) {
        console.error(
            "usage: node media-internal-peer-gate.table.test.cjs <patched bundle> [unpatched bundle]"
        );
        process.exit(2);
    }

    const nonLoopback = firstNonLoopbackV4();
    console.log("host under test :", os.hostname());
    console.log("non-loopback src:", nonLoopback || "NONE FOUND");
    console.log(
        "response api    :",
        expressMod ? "real express" : "shimmed res.status/res.json + req.hostname (no express resolvable here)"
    );
    if (!nonLoopback) {
        console.log(
            "\n!! This machine has no non-loopback IPv4 address, so the ATTACK half of\n" +
                "!! this table cannot be run. Whatever else prints below, that half is\n" +
                "!! NOT a pass. Run this where a second interface exists."
        );
    }

    const show = (r) => {
        for (const [st, l, d, note] of r.rows) {
            console.log(`  ${st.padEnd(4)}  ${l.padEnd(42)} ${d.padEnd(18)} ${note}`);
        }
        console.log(`  -> ${r.pass} passed, ${r.fail} failed`);
    };

    console.log("\n=== PATCHED gate: only a real loopback peer is admitted ===");
    const a = await runTable(patched, "patched", nonLoopback);
    show(a);

    let b = null;
    if (unpatched) {
        console.log(
            "\n=== DISCRIMINATION CHECK: the same table against the UNPATCHED gate ===\n" +
                "    Every row marked HOLE must be ADMITTED (200) here. If it is not,\n" +
                "    this test is blind and the passes above mean nothing."
        );
        b = await runTable(unpatched, "unpatched", nonLoopback);
        show(b);
        const wantHoles = buildCases(nonLoopback).filter((c) => c[7] === "HOLE").length;
        console.log(
            `  -> holes admitted by the old gate: ${b.holesAdmitted} of ${wantHoles}` +
                (b.holesAdmitted === wantHoles && wantHoles > 0 ? "  (the test discriminates)" : "  (IT DOES NOT DISCRIMINATE)")
        );
        if (wantHoles === 0 || b.holesAdmitted !== wantHoles) b.fail += 1;
    } else {
        console.log(
            "\n!! No unpatched bundle given, so the discrimination check did NOT run.\n" +
                "!! A table of passes on its own does not prove the patch did anything."
        );
    }

    const failed = a.fail + (b ? b.fail : 0);
    const complete = failed === 0 && !!nonLoopback && !!unpatched;
    console.log(
        `\nRESULT: ${failed === 0 ? "ALL PASSED" : failed + " FAILED"}` +
            (nonLoopback ? "" : "  (attack half skipped - NOT a pass)") +
            (unpatched ? "" : "  (discrimination check skipped - NOT a pass)")
    );
    process.exit(complete ? 0 : 1);
})();
