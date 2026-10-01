/* Runs against the platformGate module as it exists INSIDE a patched dist tree,
   not against the source it was built from. Give it the patched dist root.
   Usage: node tests/against-patched-copy.js <patched-dist-root> */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

const dist = process.argv[2];
if (!dist) { console.error("usage: node tests/against-patched-copy.js <patched-dist-root>"); process.exit(2); }

const gateDir = path.join(dist, "platformGate");
assert.ok(fs.existsSync(gateDir), "platformGate is not installed in this dist tree");

const registry = require(path.join(gateDir, "routePermissions.js"));
const bootCheck = require(path.join(gateDir, "bootCheck.js"));
const match = require(path.join(gateDir, "match.js"));
const token = require(path.join(gateDir, "token.js"));

let pass = 0;
const check = (what, fn) => {
    try { fn(); console.log("  PASS  " + what); pass += 1; }
    catch (err) { console.log("  FAIL  " + what + ": " + err.message); process.exitCode = 1; }
};

console.log("testing the module inside: " + gateDir);

check("the registry loaded out of the patched tree has no problems", () => {
    assert.deepEqual(registry.registryProblems(), []);
});

check("it covers every route the live build declares", () => {
    const live = JSON.parse(fs.readFileSync(path.join(__dirname, "live-routes.json"), "utf8"));
    const missing = live.filter((r) => registry.lookupRoute(r.method, r.path) === null);
    assert.deepEqual(missing.map((r) => r.method + " " + r.path), []);
    assert.ok(live.length > 100, "the fixture must actually hold the live routes");
});

check("exactly two routes are public", () => {
    assert.equal(registry.PUBLIC_ROUTES.length, 2);
});

check("the boot check agrees with a router built from the registry", () => {
    const router = express.Router();
    for (const rule of registry.ROUTE_PERMISSIONS) {
        router[rule.method.toLowerCase()](rule.path, (_q, res) => res.json({}));
    }
    const result = bootCheck.assertRouterMatchesRegistry(router);
    assert.equal(result.problems.length, 0);
    assert.equal(result.mountedCount, registry.ROUTE_PERMISSIONS.length);
});

check("the control: the boot check refuses a router with an undeclared route", () => {
    const router = express.Router();
    for (const rule of registry.ROUTE_PERMISSIONS) {
        router[rule.method.toLowerCase()](rule.path, (_q, res) => res.json({}));
    }
    router.post("/an-undeclared-route", (_q, res) => res.json({}));
    assert.throws(() => bootCheck.assertRouterMatchesRegistry(router), /carries no permission key/);
});

check("the secret check refuses an unset or reused key", () => {
    assert.throws(() => token.assertPlatformSecret({}));
    const same = "z".repeat(40);
    assert.throws(() => token.assertPlatformSecret({ ADMIN_JWT_SECRET: same, JWT_SECRET: same }));
    assert.equal(token.assertPlatformSecret({ ADMIN_JWT_SECRET: "a".repeat(40), JWT_SECRET: "b".repeat(40) }), "a".repeat(40));
});

check("the matcher answers nothing for an invented path", () => {
    assert.equal(match.matchRoute("POST", "/no-such-thing"), null);
    assert.ok(match.matchRoute("POST", "/rate/insert"));
});

check("the patched dist files carry the marker", () => {
    // controllers/CronController.js is deliberately excluded: D-4 is
    // withdrawn from this delivery, 28 September - see README.md.
    for (const rel of ["routers/Admin/index.js",
                       "controllers/Admin/OrganisationController.js"]) {
        const body = fs.readFileSync(path.join(dist, rel), "utf8");
        assert.ok(body.includes("MCM_PLATFORM_ADMIN_GATE_V1"), rel + " is not patched");
    }
});

console.log("\n" + pass + " checks passed");
