/* What a plan id is, on its own. No database, no network, nothing of
 * default-api:
 *   node --test server/services-104/plan-id-fix/test/plan-id.test.cjs
 *
 * PLAN_ID_HELPER points it at an installed copy (dist/helpers/planId.js), so
 * what is installed is what is tested. With PLAN_ID_JOI (the path of
 * default-api's own joi) the rule itself is run as the validators run it.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const P = require(process.env.PLAN_ID_HELPER || path.join(__dirname, "..", "planId.js"));

const LEGACY = ["a7b0c1d2-e3f4-5678-g9h0-123456789xyz", "b7b0c1d2-e3f4-5678-g9h0-abcdefg01234", "a7b0c1d2-e3f4-5678-g9h0-123456789abc"];
const GUID = "9b443a78-c5d2-460a-a45d-bc8895a4b1ea";
const NOT_IDS = ["", " ", "x".repeat(65), "a b", "a/b", "a.b", "a' OR 1=1 --", "a;DROP TABLE plans", "a\nb", "%", "ünïcode", "a\u0000b", null, undefined, 7, 0, true, ["a7b0c1d2"], [GUID], { $ne: null }, { uuid: GUID }];

test("the three plan ids that are not GUIDs are plan ids, and so is a GUID", () => {
    for (const id of LEGACY.concat([GUID, GUID.toUpperCase(), "x", "x".repeat(64), "plan_1", "A-b_9", ` ${GUID} `])) assert.equal(P.isPlanId(id), true, id);
});

test("NEGATIVE CONTROL: nothing else is - a list, an object, a number, nothing, 65 characters, a quote, a space inside it", () => {
    for (const id of NOT_IDS) assert.equal(P.isPlanId(id), false, JSON.stringify(id));
});

test("the rule is said once: 64 characters, and one sentence for text that is not a plan id", () => {
    assert.equal(P.MAX_LENGTH, 64);
    assert.equal(P.NOT_A_PLAN_ID, "{{#label}} is not a valid plan id");
    assert.equal(typeof P.rule, "function");
});

test("the rule, in the validators' own library: what passes is handed on trimmed; what does not is refused naming the field", { skip: !process.env.PLAN_ID_JOI && "PLAN_ID_JOI is not set" }, () => {
    const joi = require(process.env.PLAN_ID_JOI);
    const schema = joi.object({ plan_uuid: P.rule(joi).required() });
    for (const id of LEGACY.concat([GUID])) assert.deepEqual(schema.validate({ plan_uuid: id }).value, { plan_uuid: id });
    assert.deepEqual(schema.validate({ plan_uuid: ` ${LEGACY[0]} ` }).value, { plan_uuid: LEGACY[0] });
    const said = (value) => schema.validate({ plan_uuid: value }).error.details[0].message;
    for (const id of ["x".repeat(65), "a b", "a/b", "a' OR 1=1 --", "a;DROP TABLE plans", "%"]) assert.equal(said(id), '"plan_uuid" is not a valid plan id', id);
    /* what is not text, and nothing at all, are refused in the library's own words - as they were before */
    for (const id of [7, true, ["a7b0c1d2"], { $ne: null }, null]) assert.equal(said(id), '"plan_uuid" must be a string');
    assert.equal(said(""), '"plan_uuid" is not allowed to be empty');
    assert.equal(schema.validate({}).error.details[0].message, '"plan_uuid" is required');
    /* the value of a refused id is not sent back in the sentence */
    assert.equal(said("a' OR 1=1 --").includes("OR 1=1"), false);
});
