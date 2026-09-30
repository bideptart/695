/* Unit tests for the server-issued trusted-device secret.
 * Run:  node --test backend-patches/default-api/tests/trusted-device-token.test.cjs
 */
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");

const T = require(path.join(__dirname, "..", "trustedDeviceToken.cjs"));

const NOW = new Date("2026-09-15T18:00:00Z");
const later = (mins) => new Date(NOW.getTime() + mins * 60000);
const daysFromNow = (d) => new Date(NOW.getTime() + d * 86400000);

test("a fresh secret is long, random and base64url", () => {
    const a = T.newSecret();
    const b = T.newSecret();
    assert.notStrictEqual(a, b, "two secrets must differ");
    assert.ok(T.looksLikeSecret(a), "must pass its own shape check");
    assert.match(a, /^[A-Za-z0-9_-]+$/, "base64url only");
});

test("only the hash is ever stored, and it is stable", () => {
    const s = T.newSecret();
    assert.strictEqual(T.hashSecret(s), T.hashSecret(s), "same input, same hash");
    assert.notStrictEqual(T.hashSecret(s), s, "the hash is not the secret");
    assert.strictEqual(T.hashSecret(s).length, 64, "sha256 hex");
    assert.strictEqual(T.hashSecret(""), "", "empty in, empty out");
    assert.strictEqual(T.hashSecret(null), "", "null in, empty out");
});

test("junk is refused before it ever reaches the database", () => {
    for (const bad of ["", "   ", null, undefined, "short", "has spaces in it", "a".repeat(200), "semi;colon"]) {
        assert.strictEqual(T.looksLikeSecret(bad), false, `must refuse ${JSON.stringify(bad)}`);
    }
});

test("trust window is read from the environment and clamped", () => {
    assert.strictEqual(T.trustDays({}), 30, "default");
    assert.strictEqual(T.trustDays({ TRUSTED_DEVICE_DAYS: "7" }), 7);
    assert.strictEqual(T.trustDays({ TRUSTED_DEVICE_DAYS: "0" }), 30, "zero is not a window");
    assert.strictEqual(T.trustDays({ TRUSTED_DEVICE_DAYS: "-5" }), 30, "negative is not a window");
    assert.strictEqual(T.trustDays({ TRUSTED_DEVICE_DAYS: "nonsense" }), 30);
    assert.strictEqual(T.trustDays({ TRUSTED_DEVICE_DAYS: "9999" }), 90, "clamped to the maximum");
});

test("a good row on a live secret is trusted", () => {
    const { secret, row } = T.issue({ email: "Sam@Example.com", userUuid: "u-1", deviceId: "d-1", now: NOW, env: {} });
    const verdict = T.decide({ secret, row, email: "sam@example.com", now: later(1) });
    assert.strictEqual(verdict.ok, true, verdict.reason);
});

test("issue normalises the address and stores only the hash", () => {
    const { secret, row } = T.issue({ email: "  MiXeD@Example.COM ", userUuid: "u-1", now: NOW, env: {} });
    assert.strictEqual(row.email, "mixed@example.com");
    assert.strictEqual(row.token_hash, T.hashSecret(secret));
    assert.ok(!Object.values(row).includes(secret), "the secret itself is never in the row");
});

test("a secret issued for one account cannot sign another one in", () => {
    const { secret, row } = T.issue({ email: "sam@example.com", now: NOW, env: {} });
    const verdict = T.decide({ secret, row, email: "thief@example.com", now: later(1) });
    assert.strictEqual(verdict.ok, false);
    assert.match(verdict.reason, /another account/);
});

test("an expired trust asks for a code again", () => {
    const { secret, row } = T.issue({ email: "sam@example.com", now: NOW, env: {} });
    const verdict = T.decide({ secret, row, email: "sam@example.com", now: daysFromNow(31) });
    assert.strictEqual(verdict.ok, false);
    assert.match(verdict.reason, /expired/);
});

test("expiry is exclusive at the boundary", () => {
    const { secret, row } = T.issue({ email: "sam@example.com", now: NOW, env: {} });
    const exactly = new Date(row.expires_at);
    assert.strictEqual(T.decide({ secret, row, email: "sam@example.com", now: exactly }).ok, false, "at the instant it expires, it is expired");
    const justBefore = new Date(exactly.getTime() - 1000);
    assert.strictEqual(T.decide({ secret, row, email: "sam@example.com", now: justBefore }).ok, true);
});

test("a revoked device asks for a code even inside the window", () => {
    const { secret, row } = T.issue({ email: "sam@example.com", now: NOW, env: {} });
    row.revoked_at = later(5);
    const verdict = T.decide({ secret, row, email: "sam@example.com", now: later(10) });
    assert.strictEqual(verdict.ok, false);
    assert.match(verdict.reason, /revoked/);
});

test("no row (unknown secret) is refused, not crashed on", () => {
    const verdict = T.decide({ secret: T.newSecret(), row: null, email: "sam@example.com", now: NOW });
    assert.strictEqual(verdict.ok, false);
    assert.match(verdict.reason, /no matching device/);
});

test("a row with a broken expiry is refused, not trusted", () => {
    const { secret, row } = T.issue({ email: "sam@example.com", now: NOW, env: {} });
    row.expires_at = "not a date";
    assert.strictEqual(T.decide({ secret, row, email: "sam@example.com", now: NOW }).ok, false);
    row.expires_at = null;
    assert.strictEqual(T.decide({ secret, row, email: "sam@example.com", now: NOW }).ok, false);
});

test("rotation issues a new secret, kills the old one, and keeps the deadline", () => {
    const { secret, row } = T.issue({ email: "sam@example.com", now: NOW, env: {} });
    const originalExpiry = row.expires_at;
    const next = T.rotation(row, later(60));

    assert.notStrictEqual(next.secret, secret, "a new secret each use");
    assert.strictEqual(next.token_hash, T.hashSecret(next.secret));
    assert.notStrictEqual(next.token_hash, row.token_hash, "the stored hash changes");
    assert.strictEqual(next.expires_at, originalExpiry, "the window does not slide");
    assert.strictEqual(next.last_used_at.getTime(), later(60).getTime());
});

test("the stolen-copy race: whoever moves second is asked for a code", () => {
    // Person signs in, gets secret A. A thief has copied A.
    const { secret: A, row } = T.issue({ email: "sam@example.com", now: NOW, env: {} });
    assert.strictEqual(T.decide({ secret: A, row, email: "sam@example.com", now: later(1) }).ok, true);

    // The real person signs in first: the row rotates to B.
    const next = T.rotation(row, later(2));
    row.token_hash = next.token_hash;

    // The thief now presents A. The lookup is BY HASH, so A finds no row at all.
    const thiefRowLookup = T.hashSecret(A) === row.token_hash ? row : null;
    const verdict = T.decide({ secret: A, row: thiefRowLookup, email: "sam@example.com", now: later(3) });
    assert.strictEqual(verdict.ok, false, "the copied secret is dead");
    assert.match(verdict.reason, /no matching device/);

    // And the new secret still works for the real person.
    assert.strictEqual(T.decide({ secret: next.secret, row, email: "sam@example.com", now: later(4) }).ok, true);
});

test("long labels, agents and addresses are cut to fit their columns", () => {
    const { row } = T.issue({
        email: "sam@example.com",
        label: "L".repeat(400),
        userAgent: "U".repeat(900),
        ip: "1".repeat(80),
        now: NOW,
        env: {},
    });
    assert.ok(row.label.length <= 120);
    assert.ok(row.user_agent.length <= 255);
    assert.ok(row.ip_address.length <= 45);
});
