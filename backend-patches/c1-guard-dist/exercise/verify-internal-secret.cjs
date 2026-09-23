/* What the INTERNAL-SECRET edits DO - asserted on the real patched bytes.
 *
 * Same method as verify-transcript-tenant.cjs: the helpers are LIFTED OUT OF
 * THE PATCHED BUNDLE with vm, never re-implemented here, and every mode is
 * exercised. A DUMMY secret is injected through the sandbox's process.env. The
 * live value is never used, never read and is not in this file.
 *
 *   1  the compiled-in fallback literal is GONE from the bytes
 *   2  no secret configured: the credential path is dead, user sockets are fine
 *   3  the transcribe login: loopback + credential allowed, other peers not
 *   4  a transcribe identity reaches no call-control event, two ways
 *   5  dual secret: both accepted, then only NEXT after promotion
 *   6  the comparison is constant time by construction
 *   7  four mutants that must be caught
 *
 * usage: node verify-internal-secret.cjs <work-dir>
 * The work dir is the one exercise/run-lifecycle.sh builds.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const work = process.argv[2];
if (!work) { console.error("usage: node verify-internal-secret.cjs <work-dir>"); process.exit(2); }

let failures = 0;
const check = (label, want, got) => {
    const ok = JSON.stringify(want) === JSON.stringify(got);
    if (!ok) { failures++; console.log("  FAIL  " + label + "\n        want " + JSON.stringify(want) + "\n        got  " + JSON.stringify(got)); }
    else { console.log("  ok    " + label); }
    return ok;
};

const PKG = path.resolve(__dirname, "..");
const applyTo = (script, root) => {
    try { execFileSync("bash", [path.join(PKG, script), "--apply", "--root", root], { stdio: "pipe" }); return 0; }
    catch (e) { return e.status === undefined ? 1 : e.status; }
};

/* The lifecycle rolls every root back at phase 4, so the chain is re-applied
 * here before it is read - the same thing the other verifiers do. */
const socketRoot = path.join(work, "apply-socket-transcribe-login", "root");
for (const s of ["apply-socket-monitor-scope.sh", "apply-socket-hangup-identity.sh",
    "apply-socket-callctl-identity.sh", "apply-socket-transcript-identity.sh",
    "apply-socket-internal-call-auth.sh", "apply-socket-internal-secret-source.sh",
    "apply-socket-transcribe-login.sh"]) {
    check("re-applied for these checks: " + s, 0, applyTo(s, socketRoot));
}
const target = path.join(socketRoot, "src", "index.js");
if (!fs.existsSync(target)) { console.error("missing patched bundle: " + target); process.exit(2); }
const SOCK = fs.readFileSync(target, "utf8");

/* The replica in this repository carries a 259-byte placeholder where the live
 * secret was. Whatever the base tree held, the patched bytes must not hold it.
 * See docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md. */
const PLACEHOLDER_TOKEN = "MCM_REDACTED_INTERNAL_SECRET";
const BASE = fs.readFileSync(path.join(PKG, "live-bytes", "20260921-1403", "socket-api", "dist", "src", "index.js"), "utf8");

/* ------------------------------------------ lift the patched helpers out --- */
const HEAD = "const mcmInternalSecret = String(process.env.PRIVATE_CALL_SECRET";
const TAIL = "const config = {\\n";

function lift(env) {
    const i = SOCK.indexOf(HEAD);
    if (i === -1) throw new Error("the environment-only secret block is not on the bundle");
    const j = SOCK.indexOf(TAIL, i);
    if (j === -1) throw new Error("could not bound the secret block");
    /* An eval()-wrapped webpack module: backslash-n, backslash-quote and
     * backslash-backslash are all escaped in the stored string. */
    let src = SOCK.slice(i, j);
    /* mcmInternalSocketDecide lives inside the config object literal that
     * follows, so it is lifted separately and by its own boundary. */
    const dk = SOCK.indexOf("mcmInternalSocketDecide: (socket, token, where) =>");
    if (dk === -1) throw new Error("the socket decision is not on the bundle");
    const de = SOCK.indexOf("catch (e) { return { matched: false, allow: false, reason: 'decide-failed' }; } },", dk);
    if (de === -1) throw new Error("could not bound the socket decision");
    const decideSrc = "const mcmInternalSocketDecide = " +
        SOCK.slice(dk + "mcmInternalSocketDecide: ".length, de) +
        "catch (e) { return { matched: false, allow: false, reason: 'decide-failed' }; } };";
    src = (src + "\\n" + decideSrc)
        .replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    const logs = [];
    const sandbox = {
        console: {
            log: (...a) => logs.push(a.map(String).join(" ")),
            warn: (...a) => logs.push(a.map(String).join(" ")),
            error: (...a) => logs.push(a.map(String).join(" ")),
        },
        process: { env: env || {} },
        Date: Date, JSON: JSON, String: String, Boolean: Boolean, Number: Number,
    };
    vm.createContext(sandbox);
    const api = vm.runInNewContext("(function(){" + src +
        "return { tokenOk: mcmInternalTokenOk, same: mcmSameInternalSecret, decide: mcmInternalSocketDecide," +
        " secret: mcmInternalSecret, next: mcmInternalSecretNext };})()",
        sandbox, { timeout: 5000 });
    return { api, logs };
}

const SECRET = "dummy-primary-secret-value-not-the-live-one";
const NEXT = "dummy-next-secret-value-for-the-rotation";
const sock = (ip) => ({ request: { connection: { remoteAddress: ip } }, handshake: { address: ip, headers: {} } });
const sockFwd = (ip, fwd) => ({ request: { connection: { remoteAddress: ip } },
    handshake: { address: ip, headers: { "x-forwarded-for": fwd, "cf-connecting-ip": fwd } } });

console.log("\n=== 1 · the compiled-in fallback literal is gone from the bytes ===");
{
    check("the base replica DID carry a 259-byte literal (positive control)", true,
        BASE.indexOf(PLACEHOLDER_TOKEN) !== -1);
    check("the patched bytes do NOT carry it any more", false, SOCK.indexOf(PLACEHOLDER_TOKEN) !== -1);
    check("nothing falls back to a literal: the || is gone", false,
        SOCK.indexOf("PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET ||") !== -1);
    check("the secret is read from the environment and nowhere else", true,
        SOCK.indexOf("const mcmInternalSecret = String(process.env.PRIVATE_CALL_SECRET || '').trim();") !== -1);
    /* A zero proves nothing without a control of the same shape: the same
     * search finds a string that IS in the patched bytes. */
    check("CONTROL: the same search finds something that is there", true,
        SOCK.indexOf("mcmInternalTokenOk") !== -1);
}

console.log("\n=== 2 · no secret configured: the credential path is dead, not open ===");
{
    const { api, logs } = lift({});
    check("the loud start-up line was printed", true, logs.some((l) => l.indexOf("[MCM_INTERNAL_SECRET]") === 0));
    check("  and it says the variable is NOT set", true, logs.join(" ").indexOf("is NOT set") !== -1);
    check("  and it does not contain any secret value", false, logs.join(" ").indexOf(SECRET) !== -1);
    check("an empty token matches nothing", false, api.tokenOk("").ok);
    check("any token matches nothing", false, api.tokenOk("whatever-a-caller-sends").ok);
    check("  and says why", "secret-not-configured", api.tokenOk("whatever-a-caller-sends").which);
    const d = api.decide(sock("127.0.0.1"), SECRET, "test");
    check("a loopback socket presenting a credential is NOT an internal socket", false, d.matched);
    check("  so it falls through to ordinary user verification", "secret-not-configured", d.reason);
}

console.log("\n=== 3 · the transcribe login: peer address AND credential ===");
{
    const REPORT = { PRIVATE_CALL_SECRET: SECRET };
    const ENFORCE = { PRIVATE_CALL_SECRET: SECRET, INTERNAL_SOCKET_ENFORCE: "enforce" };

    for (const [mode, env] of [["report", REPORT], ["enforce", ENFORCE]]) {
        const { api } = lift(env);
        check(mode + ": loopback + credential is allowed", [true, true],
            [api.decide(sock("127.0.0.1"), SECRET, "t").matched, api.decide(sock("127.0.0.1"), SECRET, "t").allow]);
        check(mode + ": the IPv6-mapped loopback form is allowed too", true,
            api.decide(sock("::ffff:127.0.0.1"), SECRET, "t").allow);
        check(mode + ": ::1 is allowed", true, api.decide(sock("::1"), SECRET, "t").allow);
        check(mode + ": the docker bridge is allowed", true, api.decide(sock("172.17.0.4"), SECRET, "t").allow);
        check(mode + ": no credential is not an internal socket at all", false,
            api.decide(sock("127.0.0.1"), "not-the-secret", "t").matched);
    }
    {
        const { api, logs } = lift(REPORT);
        const d = api.decide(sock("203.0.113.9"), SECRET, "connection");
        check("report: a public peer with the credential is ALLOWED, and logged", [true, true], [d.matched, d.allow]);
        check("  the line says would-refuse", true, logs.join(" ").indexOf("\"decision\":\"would-refuse\"") !== -1);
        check("  and carries the peer address", true, logs.join(" ").indexOf("203.0.113.9") !== -1);
        check("  and never the credential itself", false, logs.join(" ").indexOf(SECRET) !== -1);
    }
    {
        const { api, logs } = lift(ENFORCE);
        const d = api.decide(sock("203.0.113.9"), SECRET, "connection");
        check("enforce: a public peer with the credential is REFUSED", [true, false], [d.matched, d.allow]);
        check("  reason", "peer-not-internal", d.reason);
        check("  the line says refused", true, logs.join(" ").indexOf("\"decision\":\"refused\"") !== -1);
    }
    {
        /* A forwarded header must never buy the decision. */
        const { api } = lift(ENFORCE);
        check("enforce: a forged x-forwarded-for does NOT make a public peer internal", false,
            api.decide(sockFwd("203.0.113.9", "127.0.0.1"), SECRET, "t").allow);
        check("  and a real loopback peer is still allowed with a foreign forwarded header", true,
            api.decide(sockFwd("127.0.0.1", "203.0.113.9"), SECRET, "t").allow);
    }
    {
        const { api } = lift(ENFORCE);
        check("enforce: an unreadable peer address is refused", false,
            api.decide({ request: {}, handshake: {} }, SECRET, "t").allow);
        check("  reason", "peer-unreadable", api.decide({ request: {}, handshake: {} }, SECRET, "t").reason);
    }
}

console.log("\n=== 4 · a transcribe identity reaches no call-control event ===");
{
    /* Belt one: the dispatch. connection() returns into connectionTranscribe,
     * so no other handler is ever bound to such a socket. */
    const at = SOCK.indexOf("static connection(socket) {");
    const body = SOCK.slice(at, SOCK.indexOf("static connectionTranscribe(socket) {", at));
    check("connection() dispatches on the type and RETURNS for transcribe", true,
        body.indexOf("if (userType === \\\"transcribe\\\") {") !== -1
        && body.indexOf("return SocketController.connectionTranscribe(socket);") !== -1);
    const tr = SOCK.slice(SOCK.indexOf("static connectionTranscribe(socket) {"),
        SOCK.indexOf("static connectionAiBot(socket) {"));
    const bound = (tr.match(/socket\.on\(\\"([a-z-]+)\\"/g) || []).map((s) => s.replace(/.*\\"([a-z-]+)\\".*/, "$1"));
    check("a transcribe socket binds exactly three events", ["transcribe-con", "transcribe-detail", "disconnect"], bound);
    for (const ev of ["call-hangup", "call-transfer", "remove-call-conf", "merge-call", "park-call", "transcript"]) {
        check("  " + ev + " is NOT one of them", false, bound.indexOf(ev) !== -1);
    }

    /* Belt two: the stamp. {type:"transcribe"} has no domain and no extension,
     * so the guards this package built fail closed against it anyway. */
    const m = SOCK.indexOf("static async mcmStampTenant(socket, data, event)");
    check("the stamp helper is on the bundle", true, m !== -1);
    const helper = SOCK.slice(m, m + 2400);
    check("  it only writes a tenant proof when the token HAS a tenant", true,
        helper.indexOf("if (dom && ext) { data.tenant_proof = 'socket-api'; return true; }") !== -1);
}

console.log("\n=== 5 · dual secret: the rotation needs no outage ===");
{
    const BOTH = { PRIVATE_CALL_SECRET: SECRET, PRIVATE_CALL_SECRET_NEXT: NEXT, INTERNAL_SOCKET_ENFORCE: "enforce" };
    const { api, logs } = lift(BOTH);
    check("the start-up line says a second value is present", true, logs.join(" ").indexOf("second value present: yes") !== -1);
    check("  and prints neither value", false, logs.join(" ").indexOf(SECRET) !== -1 || logs.join(" ").indexOf(NEXT) !== -1);
    check("the OLD value is still accepted", [true, "primary"], [api.tokenOk(SECRET).ok, api.tokenOk(SECRET).which]);
    check("the NEW value is accepted as well", [true, "next"], [api.tokenOk(NEXT).ok, api.tokenOk(NEXT).which]);
    check("a third value is accepted by neither", false, api.tokenOk("some-other-secret").ok);
    check("both open a loopback socket", [true, true],
        [api.decide(sock("127.0.0.1"), SECRET, "t").allow, api.decide(sock("127.0.0.1"), NEXT, "t").allow]);

    /* Promotion: NEXT becomes the primary and the old value is removed. */
    const { api: after } = lift({ PRIVATE_CALL_SECRET: NEXT, INTERNAL_SOCKET_ENFORCE: "enforce" });
    check("after promotion the new value is the primary", [true, "primary"],
        [after.tokenOk(NEXT).ok, after.tokenOk(NEXT).which]);
    check("after promotion the OLD value opens nothing", false, after.tokenOk(SECRET).ok);
    check("  and it is not an internal socket either", false, after.decide(sock("127.0.0.1"), SECRET, "t").matched);
}

console.log("\n=== 6 · the comparison does not stop at the first wrong byte ===");
{
    const { api } = lift({ PRIVATE_CALL_SECRET: SECRET });
    check("=== would have said false; so does the comparator", false, api.same(SECRET, SECRET.slice(0, -1) + "x"));
    check("an equal pair is true", true, api.same(SECRET, SECRET));
    check("a much shorter guess is false", false, api.same(SECRET, "d"));
    check("a much longer guess is false", false, api.same(SECRET, SECRET + "aaaaaaaaaaaaaaaa"));
    /* The property that matters is structural, not a timing measurement, which
     * is why it is asserted on the source: one fixed loop count, always. */
    const i = SOCK.indexOf("const mcmSameInternalSecret");
    const src = SOCK.slice(i, i + 420);
    check("the loop runs a FIXED number of iterations", true, src.indexOf("N = 512") !== -1 && src.indexOf("i < N") !== -1);
    check("  and the length difference is folded in, not short-circuited", true,
        src.indexOf("d = A.length ^ B.length") !== -1);
    check("  and there is no early return inside the loop", false, /for \([^)]*\) \{[^}]*return/.test(src));
}

console.log("\n=== 7 · mutants: each of these must be CAUGHT ===");
{
    const mutants = [
        ["the fallback literal is put back", (t) => t.replace(
            "PRIVATE_CALL_SECRET: mcmInternalSecret,",
            "PRIVATE_CALL_SECRET: mcmInternalSecret || 'a-literal-again',"),
            (t) => t.indexOf("'a-literal-again'") === -1],
        ["the peer test is dropped", (t) => t.replace(
            "if (peerOk && ip) return { matched: true, allow: true, reason: 'peer-internal', peer_ip: ip, which: t.which }; ",
            "return { matched: true, allow: true, reason: 'peer-internal', peer_ip: ip, which: t.which }; "),
            (t) => t.indexOf("if (peerOk && ip) return") !== -1],
        ["the forwarded header is trusted for the decision", (t) => t.replace(
            "|| hs.address || '').trim().toLowerCase();",
            "|| hs.address || (hs.headers && hs.headers['x-forwarded-for']) || '').trim().toLowerCase();"),
            (t) => t.indexOf("(hs.headers && hs.headers['x-forwarded-for']) ||") === -1],
        ["the early return in ensureVerifiedUser comes back", (t) => t.replace(
            "if (!raw) return socket.user;",
            "if (!raw || raw === secret_1.default.PRIVATE_CALL_SECRET) return socket.user;"),
            (t) => t.indexOf("if (!raw || raw === secret_1.default.PRIVATE_CALL_SECRET) return socket.user;") === -1],
    ];
    for (const [label, mutate, detector] of mutants) {
        const mutated = mutate(SOCK);
        check("mutant changed the bytes (the mutant is real)", true, mutated !== SOCK);
        check("  CAUGHT: " + label, false, detector(mutated));
        check("  and the detector passes the real patched bytes", true, detector(SOCK));
    }
}

console.log("\n" + (failures === 0 ? "all internal-secret checks passed" : failures + " check(s) FAILED"));
process.exit(failures === 0 ? 0 : 1);
