/* The fax purchase rules on their own. No database, no network:
 *   node --test server/services-104/fax-purchase-rules/test/rules.test.cjs
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const rules = require("../faxPurchaseRules.js");

test("the offer is United States, local", () => {
    assert.deepEqual({ ...rules.FAX_OFFER }, { countryIso: "US", didType: "L", numberType: "local" });
    assert.equal(rules.checkFaxOffer({ countryIso: "US", didType: "L" }).ok, true);
    assert.equal(rules.checkFaxOffer({ countryIso: "us", numberType: "local" }).ok, true);
});

test("toll-free is refused however it is asked for", () => {
    assert.equal(rules.checkFaxOffer({ countryIso: "US", didType: "T" }).ok, false);
    assert.equal(rules.checkFaxOffer({ countryIso: "US", numberType: "toll_free" }).ok, false);
    assert.equal(rules.checkFaxOffer({ countryIso: "US", didType: "t" }).ok, false);
    assert.match(rules.checkFaxOffer({ didType: "T" }).message, /United States local numbers only/);
});

test("another country is refused, including the one that shares +1", () => {
    assert.equal(rules.checkFaxOffer({ countryIso: "CA", didType: "L" }).ok, false);
    assert.equal(rules.checkFaxOffer({ countryIso: "GB", numberType: "local" }).ok, false);
    assert.equal(rules.checkFaxOffer({ countryIso: "", didType: "L" }).ok, false);
});

test("a field the request does not carry is not judged", () => {
    assert.equal(rules.checkFaxOffer({}).ok, true);
    assert.equal(rules.checkFaxOffer().ok, true);
});

test("a US local number is +1 and ten digits", () => {
    assert.equal(rules.checkUsLocalNumber("+12125550100").ok, true);
    assert.equal(rules.checkUsLocalNumber("1 (212) 555-0100").ok, true);
});

test("a number that cannot be a US local number is refused", () => {
    for (const bad of ["+442071234567", "+18005550100", "+18885550100", "+1212555010", "+121255501000", "+10125550100", "+11125550100", "", null, "abc"]) {
        assert.equal(rules.checkUsLocalNumber(bad).ok, false, String(bad));
    }
});

test("a trial company cannot buy, in the portal's own words", () => {
    const verdict = rules.checkPlanState({ is_trial: "Y", plan_status: "ACTIVE" });
    assert.equal(verdict.ok, false);
    assert.match(verdict.message, /isn’t available on a trial/);
});

test("an expired plan cannot buy", () => {
    const verdict = rules.checkPlanState({ is_trial: "N", plan_status: "EXPIRED" });
    assert.equal(verdict.ok, false);
    assert.match(verdict.message, /until your subscription is renewed/);
});

test("an active paid plan can buy; a company with no plan status recorded is not blocked", () => {
    assert.equal(rules.checkPlanState({ is_trial: "N", plan_status: "ACTIVE" }).ok, true);
    assert.equal(rules.checkPlanState({ is_trial: "N", plan_status: null }).ok, true);
});

test("a company that does not exist cannot buy", () => {
    assert.equal(rules.checkPlanState(null).ok, false);
});

test("the person a line is for must be in the buyer's company", () => {
    assert.equal(rules.checkAssignee({ uuid: "u1", company_uuid: "c1" }, "c1").ok, true);
    assert.equal(rules.checkAssignee({ uuid: "u1", company_uuid: "c2" }, "c1").ok, false);
    assert.equal(rules.checkAssignee(null, "c1").ok, false);
    assert.equal(rules.checkAssignee({ uuid: "u1", company_uuid: "" }, "").ok, false);
});

test("a stranger and a missing person get the same answer", () => {
    assert.equal(rules.checkAssignee(null, "c1").message, rules.checkAssignee({ uuid: "u", company_uuid: "c2" }, "c1").message);
});

test("the number goes to the named person, else to the buyer", () => {
    assert.equal(rules.ownerOfPurchasedNumber({ did_assign_user_uuid: "assignee" }, "buyer"), "assignee");
    assert.equal(rules.ownerOfPurchasedNumber({ did_assign_user_uuid: "" }, "buyer"), "buyer");
    assert.equal(rules.ownerOfPurchasedNumber({}, "buyer"), "buyer");
    assert.equal(rules.ownerOfPurchasedNumber(null, "buyer"), "buyer");
    assert.equal(rules.ownerOfPurchasedNumber({ did_assign_user_uuid: "  " }, "buyer"), "buyer");
});
