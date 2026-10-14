/* helpers/stripeModes.js, the decisions, with no database and no network:
 *
 *   node --test test/decisions.test.cjs        (from the kit; or STRIPE_MODES_DIST=<dist> for the installed copy)
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const M = require(process.env.STRIPE_MODES_DIST ? path.join(path.resolve(process.env.STRIPE_MODES_DIST), "helpers/stripeModes.js") : "../stripeModes.js");

const TEST_PK = "pk_test_51RklY3Q2XgrENoiAAAAAA";
const LIVE_SK = "sk_live_51GQYprGlzkjp8EJSBBBBBB";

test("what a key is", () => {
    assert.deepEqual(M.keyFacts(TEST_PK), { kind: "publishable", mode: "test", account: "51RklY3Q2XgrENoi" });
    assert.equal(M.keyFacts("rk_live_51GQYprGlzkjp8EJSx").kind, "restricted");
    assert.equal(M.keyFacts("whsec_abc").kind, "webhook");
    assert.equal(M.keyFacts("https://example.com").kind, null);
});

test("the 9 Oct mix-up - a test publishable key, a live secret key, a URL as the webhook secret - cannot be saved", () => {
    const { problems } = M.mergeSet("test", {}, { publish_key: TEST_PK, secret_key: LIVE_SK, webhook_secret: "https://695api.example.test/api/payment/webhook/payment-status" });
    assert.match(problems.secret_key, /live key/);
    assert.match(problems.webhook_secret, /web address/);
});

test("same mode, two accounts: refused; a field left out keeps its stored value", () => {
    let plan = M.mergeSet("test", {}, { publish_key: TEST_PK, secret_key: "sk_test_51GQYprGlzkjp8EJSBBBBBB", webhook_secret: "whsec_x" });
    assert.match(plan.problems.secret_key, /different Stripe accounts/);
    plan = M.mergeSet("test", { publish_key: TEST_PK, secret_key: "sk_test_51RklY3Q2XgrENoiCCCC", webhook_secret: "whsec_old" }, { webhook_secret: "whsec_new" });
    assert.deepEqual(plan.problems, {});
    assert.equal(plan.next.secret_key, "sk_test_51RklY3Q2XgrENoiCCCC");
    assert.deepEqual(plan.changed, ["webhook_secret"]);
});

test("Stripe's own account must be the keys' account", () => {
    const set = { publish_key: "pk_live_51GQYprGlzkjp8EJSabc" };
    assert.equal(M.readAccountCheck("live", set, { status: 200, body: { id: "acct_1GQYprGlzkjp8EJS" } }).ok, true);
    assert.match(M.readAccountCheck("live", set, { status: 200, body: { id: "acct_1RklY3Q2XgrENoiX" } }).problem, /not the account/);
    assert.match(M.readAccountCheck("live", set, { status: 401 }).problem, /refused the secret key/);
    assert.match(M.readAccountCheck("live", set, { status: 0, reachError: "timeout" }).problem, /could not be reached/);
});

test("which mode, which keys: never the other mode's keys", () => {
    assert.equal(M.resolveMode({ eventMode: "test", companyMode: "live", defaultMode: "live" }), "test");
    assert.equal(M.resolveMode({ companyMode: null, defaultMode: null, activePublishKey: "pk_live_x" }), "live");
    const active = { stripe_publish_key: "pk_test_51Aa", stripe_secret_key: "sk_test_51Aa", stripe_webhook_secret: "whsec_a" };
    assert.equal(M.pickSet({ mode: "test", sets: {}, active }).stripe_secret_key, "sk_test_51Aa");
    assert.equal(M.pickSet({ mode: "live", sets: {}, active }).stripe_secret_key, "", "no live set: nothing, not the test keys");
    assert.equal(M.pickSet({ mode: "live", sets: { live: { secret_key: "sk_live_1", publish_key: "pk_live_1", webhook_secret: "whsec_l" } }, active }).stripe_secret_key, "sk_live_1");
});

test("money in flight, and what a switch warns about", () => {
    const moving = M.inFlight({ paymentIntents: [{ id: "pi_1", status: "succeeded" }, { id: "pi_2", status: "processing" }], sessions: [{ id: "cs_1", status: "open" }] });
    assert.deepEqual(moving.map((m) => m.id), ["pi_2", "cs_1"]);
    assert.match(M.inFlightWords(moving), /still processing and 1 more/);
    const warnings = M.switchWarnings("live", { cardsInTarget: 0, autoRechargeUsers: 1, extraStorageGb: 5 });
    assert.deepEqual(warnings.map((w) => w.code), ["auto_recharge_without_card", "extra_storage_without_card"]);
    assert.equal(warnings[1].needsConsent, true);
    assert.deepEqual(M.switchWarnings("live", { cardsInTarget: 1, autoRechargeUsers: 1, extraStorageGb: 5 }), []);
});

test("a set as the back office sees it carries no secret", () => {
    const masked = M.maskSet("live", { publish_key: "pk_live_51GQYprGlzkjp8EJSzzzz", secret_key: "sk_live_51GQYprGlzkjp8EJSyyyy", webhook_secret: "whsec_xxxx9999", account_id: "acct_1GQYprGlzkjp8EJS" });
    assert.equal(masked.complete, true);
    assert.equal(masked.secret_key.last4, "yyyy");
    assert.doesNotMatch(JSON.stringify(masked), /51GQYprGlzkjp8EJSyyyy|whsec_xxxx9999/);
});
