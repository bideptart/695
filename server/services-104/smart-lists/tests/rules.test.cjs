"use strict";
/* MCM_SMART_LISTS_V1 - the rule language: validation (422 messages) and the
 * Mongo filter each rule compiles to, run with Mongo semantics (sift) over
 * contact documents shaped like contact-api's model.
 *
 *   MCM_APP_DIR=<copy with node_modules> MCM_HELPER=<mcm-smart-lists.cjs> node --test rules.test.cjs
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const APP = process.env.MCM_APP_DIR;
const H = require(process.env.MCM_HELPER);
const sift = (() => { const m = require(path.join(APP, "node_modules", "sift")); return m.default || m; })();
const joi = require(path.join(APP, "node_modules", "joi"));
const deps = { joi };

const NOW = new Date("2026-10-19T12:00:00.000Z");
const day = (n) => new Date(NOW.getTime() - n * 86400000);
const C = "company-a";
const people = [
    { _id: "p1", companyId: C, type: "LEAD", name: { first: "Ann", last: "Lee" }, contact: { phone: "+447700900123", email: "ann@acme.co.uk" }, profile: { company: "Acme Ltd", gender: "FEMALE" }, address: { city: "London", state: "England", zipcode: "SW1A 1AA", country: { value: "GB", label: "United Kingdom" } }, tag: "VIP", is_vip: true, is_dnc: false, consent: { status: "GIVEN" }, crmMeta: { sourceCrm: "HUBSPOT" }, mode: "hubspot", createdAt: day(2) },
    { _id: "p2", companyId: C, type: "LEAD", name: { first: "Bob", last: "Stone" }, contact: { phone: "14155550100", email: "bob@Example.com" }, profile: { company: "Beta (US) Inc." }, address: { city: "San Francisco", state: "CA", country: { value: "US", label: "United States" } }, tag: "STANDARD", is_vip: false, is_dnc: true, createdAt: day(40) },
    { _id: "p3", companyId: C, type: "LEAD", name: { first: "Cara", last: null }, contact: { phone: "4155550100", email: null }, profile: { company: null }, address: { city: "", country: {} }, tag: "DNC", is_dnc: true, consent: { status: "REFUSED" }, mode: "ms_teams", createdAt: day(400) },
    { _id: "p4", companyId: C, type: "CONTACT", name: { first: "Dan", last: "Lee" }, contact: { phone: "+1 415 555 0101", email: "dan@acme.co.uk" }, address: { city: "london" }, tag: "STANDARD", createdAt: day(1) },
    { _id: "p5", companyId: "company-b", type: "LEAD", name: { first: "Ann", last: "Lee" }, contact: { phone: "+447700900999" }, address: { city: "London" }, createdAt: day(1) },
    { _id: "p6", companyId: C, name: { first: "Eve" }, contact: { phone: "0044 20 7946 0000" }, address: { city: "Leeds" }, createdAt: day(5) },
];

const run = (criteria, type = "LEAD", extra = {}) => {
    const c = H.validateCriteria(criteria, deps);
    const q = H.compile(c, Object.assign({ companyId: C, type }, extra), NOW);
    return people.filter(sift(JSON.parse(JSON.stringify(q), (k, v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v) : v)))).map((p) => p._id).sort();
};
const rule = (field, op, value, match) => ({ match: match || "all", rules: [{ field, op, value }] });
const bad = (criteria, re) => assert.throws(() => H.validateCriteria(criteria, deps), (e) => e instanceof H.RuleError && e.status === 422 && re.test(e.message));

test("company and kind are always scoped: a LEAD list never sees another company or CONTACT rows", () => {
    assert.deepEqual(run(rule("city", "eq", "london")), ["p1"]);
    assert.deepEqual(run(rule("city", "eq", "london"), "CONTACT"), ["p4"]);
    assert.deepEqual(run(rule("city", "eq", "leeds"), "CONTACT"), ["p6"], "a row with no type counts as CONTACT");
});

test("text operators on name / company / city / state / zipcode", () => {
    assert.deepEqual(run(rule("name", "eq", "ann lee")), ["p1"]);
    assert.deepEqual(run(rule("name", "eq", "lee")), ["p1"]);
    assert.deepEqual(run(rule("name", "contains", "o")), ["p2"]);
    assert.deepEqual(run(rule("name", "starts_with", "ca")), ["p3"]);
    assert.deepEqual(run(rule("company", "contains", "(US)")), ["p2"], "regex characters are literal");
    assert.deepEqual(run(rule("company", "eq", "acme ltd")), ["p1"]);
    assert.deepEqual(run(rule("company", "exists")), ["p1", "p2"]);
    assert.deepEqual(run(rule("company", "not_exists")), ["p3"]);
    assert.deepEqual(run(rule("city", "in", ["London", "san francisco"])), ["p1", "p2"]);
    assert.deepEqual(run(rule("city", "not_in", ["London"])), ["p2", "p3"]);
    assert.deepEqual(run(rule("city", "neq", "London")), ["p2", "p3"]);
    assert.deepEqual(run(rule("city", "not_exists")), ["p3"], "an empty string is empty");
    assert.deepEqual(run(rule("state", "eq", "ca")), ["p2"]);
    assert.deepEqual(run(rule("zipcode", "starts_with", "sw1")), ["p1"]);
});

test("a regex in the value is taken literally (no injection, no catastrophic pattern)", () => {
    assert.deepEqual(run(rule("name", "contains", ".*")), []);
    assert.deepEqual(run(rule("name", "eq", "(a+)+$")), []);
    const q = H.compile(H.validateCriteria(rule("city", "contains", "a|b"), deps), { companyId: C, type: "LEAD" }, NOW);
    assert.match(JSON.stringify(q), /a\\\\\|b/);
});

test("phone country code: +44, 0044 and long digit-only numbers; a 10-digit local number has no code", () => {
    assert.deepEqual(run(rule("phone_country_code", "eq", "44")), ["p1"]);
    assert.deepEqual(run(rule("phone_country_code", "eq", "+1")), ["p2"]);
    assert.deepEqual(run(rule("phone_country_code", "eq", "1"), "CONTACT"), ["p4"]);
    assert.deepEqual(run(rule("phone_country_code", "eq", "44"), "CONTACT"), ["p6"]);
    assert.deepEqual(run(rule("phone_country_code", "eq", "41")), [], "4155550100 is not Switzerland");
    assert.deepEqual(run(rule("phone_country_code", "in", ["44", "1"])), ["p1", "p2"]);
    assert.deepEqual(run(rule("phone_country_code", "not_in", ["44"])), ["p2", "p3"]);
    bad(rule("phone_country_code", "eq", "44a"), /1 to 4 digits/);
});

test("email domain", () => {
    assert.deepEqual(run(rule("email_domain", "eq", "@acme.co.uk")), ["p1"]);
    assert.deepEqual(run(rule("email_domain", "eq", "example.com")), ["p2"], "case-insensitive");
    assert.deepEqual(run(rule("email_domain", "contains", "acme")), ["p1"]);
    assert.deepEqual(run(rule("email_domain", "neq", "acme.co.uk")), ["p2", "p3"]);
    assert.deepEqual(run(rule("email_domain", "not_exists")), ["p3"]);
    assert.deepEqual(run(rule("email_domain", "eq", "co.uk")), [], "a domain is matched whole");
    bad(rule("email_domain", "eq", "acme com"), /not an email domain/);
});

test("country matches the stored code or the label", () => {
    assert.deepEqual(run(rule("country", "eq", "gb")), ["p1"]);
    assert.deepEqual(run(rule("country", "eq", "United States")), ["p2"]);
    assert.deepEqual(run(rule("country", "not_exists")), ["p3"]);
});

test("source, tag, consent, gender, flags", () => {
    assert.deepEqual(run(rule("source", "eq", "hubspot")), ["p1"]);
    assert.deepEqual(run(rule("source", "eq", "MS TEAMS")), ["p3"]);
    assert.deepEqual(run(rule("source", "exists")), ["p1", "p3"]);
    assert.deepEqual(run(rule("source", "not_exists")), ["p2"]);
    assert.deepEqual(run(rule("tag", "eq", "vip")), ["p1"]);
    assert.deepEqual(run(rule("tag", "not_in", ["VIP", "DNC"])), ["p2"]);
    assert.deepEqual(run(rule("consent", "eq", "UNKNOWN")), ["p2"], "no consent recorded = UNKNOWN");
    assert.deepEqual(run(rule("consent", "neq", "GIVEN")), ["p2", "p3"]);
    assert.deepEqual(run(rule("gender", "eq", "female")), ["p1"]);
    assert.deepEqual(run(rule("is_vip", "eq", true)), ["p1"]);
    assert.deepEqual(run(rule("is_vip", "eq", "false")), ["p2", "p3"], "missing flag counts as false");
    assert.deepEqual(run(rule("is_dnc", "neq", true)), ["p1"]);
    assert.deepEqual(run(rule("is_blocked", "eq", false)), ["p1", "p2", "p3"]);
    bad(rule("tag", "eq", "GOLD"), /STANDARD, VIP, BLOCK, DNC/);
    bad(rule("is_vip", "eq", "yes"), /true or false/);
});

test("dates: before / after a day (UTC) and days ago", () => {
    assert.deepEqual(run(rule("created", "before", "2026-09-10")), ["p2", "p3"]);
    assert.deepEqual(run(rule("created", "after", "2026-10-16")), ["p1"], "after a day = from the next day");
    assert.deepEqual(run(rule("created_days_ago", "lt", 7)), ["p1"]);
    assert.deepEqual(run(rule("created_days_ago", "gt", 30)), ["p2", "p3"]);
    bad(rule("created", "before", "yesterday"), /not a date/);
    bad(rule("created_days_ago", "gt", 1.5), /whole number/);
});

test("match all / any", () => {
    const rules = [{ field: "city", op: "eq", value: "london" }, { field: "is_dnc", op: "eq", value: true }];
    assert.deepEqual(run({ match: "all", rules }), []);
    assert.deepEqual(run({ match: "any", rules }), ["p1", "p2", "p3"]);
    assert.deepEqual(run({ rules }), [], "match defaults to all");
});

test("refusals are 422 with a sentence: unknown field / op, op not allowed, too many rules, bad shapes", () => {
    bad(rule("custom.colour", "eq", "red"), /field must be one of/);
    bad(rule("city", "matches", "x"), /op must be one of/);
    bad(rule("city", "before", "2026-01-01"), /City cannot use "before"/);
    bad(rule("tag", "contains", "V"), /Tag cannot use "contains"/);
    bad({ rules: Array.from({ length: 21 }, () => ({ field: "city", op: "eq", value: "x" })) }, /at most 20 rules/);
    bad({ rules: [] }, /at least one rule/);
    bad({ match: "all" }, /rules is required/);
    bad({ rules: [{ field: "city", op: "eq", value: "x", extra: 1 }] }, /not allowed/);
    bad({ rules: [{ field: "city", op: "eq", value: "x" }], where: {} }, /not allowed/);
    bad(null, /needs a rule/);
    bad(rule("city", "eq", ""), /needs a value/);
    bad(rule("city", "eq", { $ne: 1 }), /needs a text value/);
    bad(rule("city", "in", "London"), /list of values/);
    bad(rule("city", "in", Array.from({ length: 51 }, (_, i) => `c${i}`)), /at most 50 values/);
    bad(rule("city", "eq", "x".repeat(201)), /longer than 200/);
});

test("operator objects in values never reach the query", () => {
    const c = H.validateCriteria({ rules: [{ field: "city", op: "in", value: ["a", "b"] }] }, deps);
    assert.deepEqual(c.rules[0].value, ["a", "b"]);
    assert.throws(() => H.validateCriteria(rule("city", "in", [{ $gt: "" }]), deps), /needs a text value/);
});

test("the old system-list criteria are not rules, and system lists are never smart lists", () => {
    assert.equal(H.isSmartGroup({ groupMode: "SMART", generatedBy: "SYSTEM", filterCriteria: { source: "HUBSPOT" } }), false);
    assert.equal(H.isSmartGroup({ groupMode: "SMART", generatedBy: "SYSTEM", filterCriteria: { rules: [] } }), false);
    assert.equal(H.isSmartGroup({ groupMode: "SMART", generatedBy: "COMPANY", filterCriteria: { source: "X" } }), false);
    assert.equal(H.isSmartGroup({ groupMode: "STATIC", generatedBy: "COMPANY", filterCriteria: { rules: [] } }), false);
    assert.equal(H.isSmartGroup({ groupMode: "SMART", generatedBy: "COMPANY", filterCriteria: { rules: [] } }), true);
});

test("masked phones keep the last 4 digits only", () => {
    assert.equal(H.maskPhone("+447700900123"), "+••••••••0123");
    assert.equal(H.maskPhone("123"), "••123");
    assert.equal(H.maskPhone(null), null);
});

test("the catalogue lists every field with its operators and labels", () => {
    const cat = H.catalogue();
    assert.equal(cat.length, Object.keys(H.FIELDS).length);
    for (const f of cat) for (const o of f.ops) assert.ok(H.OPS.includes(o.op) && o.label);
});
