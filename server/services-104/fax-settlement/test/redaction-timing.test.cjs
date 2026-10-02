/* How long each rule of the log redaction takes on text made to be slow.
 *
 *   node --test server/services-104/fax-settlement/test/redaction-timing.test.cjs
 *   REDACTION_HELPER=/path/to/dist/helpers/requestLogRedaction.js node --test ...   (the installed copy)
 *
 * The request logger runs the rules on the event loop, on whatever anybody
 * sends, before they have signed in. Two rules took time that grew with the
 * square of the text (a megabyte of "eyJaaaaaaaaa-" was a minute); this is the
 * test that would have said so, and says so of any rule added later:
 *
 *   EVERY rule the helper exports - the very functions redactLogText runs, and
 *   the learning of names that goes before them - is run on EVERY piece of
 *   test/adversarial.cjs, repeated to 1 MB and to 5 MB. None may take more
 *   than 500 ms at 5 MB.
 *
 * and, because the logger does not search a text longer than its ceiling at
 * all: the whole of redactLogText on every piece repeated to exactly the
 * ceiling - what one request can cost at most - may not take more than 250 ms.
 *
 * and, because NO ceiling stands before them: every function the helper exports
 * that masks a person's address or number (maskEmail, maskPhone, maskContact)
 * on long runs of each character a contact is made of, and mixtures, at 100 kB,
 * 1 MB and 5 MB - none may take more than 50 ms.
 *
 * WHAT THIS PROMISES, AND WHAT IT DOES NOT. The pieces are the texts their
 * authors and two reviews could think of (the second review found a shape the
 * first list did not have: a name packed with a fragment and a megabyte of
 * spaces after it, a second and a half). A text nobody has thought of may be
 * slower than anything here. So the promise that does NOT rest on the list is
 * the ceiling: the LOGGER searches no entry longer than 256 kB, and the whole
 * redaction of every piece at that length is timed here (250 ms allowed; a few
 * tens of ms measured). The SCRUB of logs already on disk has no ceiling; what
 * holds for it is that every rule is one search that tries nothing twice - its
 * time grows with the length of a line, not with its square - and that the
 * whole redaction of a 5 MB line, on each rule's own slowest piece, is timed
 * here too (2 s allowed; about half a second measured).
 *
 * A time over three fifths of its limit is taken again, twice, and the best of
 * the three counts: a machine that was busy for a moment is not a slow rule.
 * REDACTION_TIMING_TABLE=1 prints, for every rule, its slowest piece at each size.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pieces, timeRules, timeAtTheCeiling, timeStoredLine, timeWithheld, table, maskFunctions, timeMasks, maskTable, MASK_PIECES } = require("./adversarial.cjs");

const helperPath = process.env.REDACTION_HELPER ? path.resolve(process.env.REDACTION_HELPER) : path.join(__dirname, "..", "requestLogRedaction.js");
const helper = require(helperPath);
const LIMIT_AT_5_MB = Number(process.env.REDACTION_TIMING_LIMIT_MS || 500);
const LIMIT_AT_THE_CEILING = Number(process.env.REDACTION_CEILING_LIMIT_MS || 250);
const LIMIT_FOR_A_MASK = Number(process.env.REDACTION_MASK_LIMIT_MS || 50);
const LIMIT_FOR_A_STORED_LINE = Number(process.env.REDACTION_STORED_LIMIT_MS || 2000);

test("the helper exports its rules, and they are the ones redactLogText runs", () => {
    assert.ok(Array.isArray(helper.RULES) && helper.RULES.length >= 15, "RULES");
    assert.equal(typeof helper.LEARNING.run, "function");
    for (const rule of helper.RULES) assert.ok(typeof rule.name === "string" && rule.name && typeof rule.run === "function", String(rule && rule.name));
    assert.equal(new Set(helper.RULES.map((rule) => rule.name)).size, helper.RULES.length, "every rule has a name of its own");
    /* the rules, one after the other, are what redactLogText does to a text under its ceiling */
    const samples = ['{"password":"x","otp":1,"blob":"eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.c2lnbmF0dXJl"}', "GET /api/media/direct/c-1/fax/document-one.pdf?token=abc 200 and document-one.pdf again",
        "[MASTER_OTP] bypass used email=ada.lovelace@example.com device=d", "card 4242 4242 4242 4242 Bearer abcdefghijklmnopqrstuvwxyz"];
    for (const sample of samples) {
        let out = sample;
        /* (the names are learned by the helper itself: a rule is handed what LEARNING found) */
        const names = helper.learnedNames ? helper.learnedNames(sample) : undefined;
        for (const rule of helper.RULES) out = rule.run(out, names);
        assert.equal(out, helper.redactLogText(sample), sample);
        assert.notEqual(out, sample);
    }
});

test("the two copies of the pieces are one: the SMS service's tests time its rules against the same text", () => {
    const other = path.join(__dirname, "..", "..", "sms-api-fax", "test", "adversarial.cjs");
    if (!fs.existsSync(other)) return;   /* (this file, on its own in a service's source) */
    assert.equal(fs.readFileSync(other, "utf8"), fs.readFileSync(path.join(__dirname, "adversarial.cjs"), "utf8"));
});

test(`NEGATIVE CONTROL: no rule takes more than ${LIMIT_AT_5_MB} ms on 5 MB of any piece of text made to be slow`, () => {
    assert.ok(pieces().length > 500, `${pieces().length} pieces`);
    const result = timeRules(helper, LIMIT_AT_5_MB);
    if (process.env.REDACTION_TIMING_TABLE) for (const line of table(result, path.basename(helperPath))) console.log(`# ${line}`);
    assert.deepEqual(result.over, []);
    /* a line of a log already on disk, which no ceiling shortens: the whole redaction of 5 MB, on each rule's slowest piece */
    const stored = timeStoredLine(helper, result, LIMIT_FOR_A_STORED_LINE);
    if (process.env.REDACTION_TIMING_TABLE) console.log(`# the whole redaction of a stored line of 5 MB (no ceiling): slowest ${stored.ms.toFixed(0)} ms, ${stored.piece}`);
    assert.ok(stored.ms <= LIMIT_FOR_A_STORED_LINE, `${Math.round(stored.ms)} ms for a stored line of 5 MB of ${stored.piece}`);
});

test(`NEGATIVE CONTROL: the whole redaction of any such text at the ceiling - the most one request can cost - takes no more than ${LIMIT_AT_THE_CEILING} ms, and a character more is not searched`, () => {
    assert.equal(typeof helper.SCAN_MAX, "number");
    const { worst, searched } = timeAtTheCeiling(helper, LIMIT_AT_THE_CEILING);
    if (process.env.REDACTION_TIMING_TABLE) console.log(`# the whole redaction at the ceiling (${helper.SCAN_MAX} characters): slowest ${worst.ms.toFixed(0)} ms, ${worst.piece}`);
    assert.deepEqual(searched, []);
    assert.ok(worst.ms <= LIMIT_AT_THE_CEILING, `${Math.round(worst.ms)} ms on ${worst.piece}`);
    /* an entry of 5 MB that begins as a request's does: which request it was is read from its head, and that is all the reading there is */
    const withheld = timeWithheld(helper, LIMIT_FOR_A_MASK);
    if (process.env.REDACTION_TIMING_TABLE) console.log(`# an entry of 5 MB withheld, its head read: slowest ${withheld.worst.ms.toFixed(1)} ms, ${withheld.worst.piece}`);
    assert.deepEqual(withheld.searched, []);
    assert.ok(withheld.worst.ms <= LIMIT_FOR_A_MASK, `${Math.round(withheld.worst.ms)} ms on ${withheld.worst.piece}`);
});

test(`NEGATIVE CONTROL: no function that masks a person's address or number takes more than ${LIMIT_FOR_A_MASK} ms on 5 MB of anything - they are called with what a caller sent, and no ceiling stands before them`, () => {
    const names = maskFunctions(helper).map((fn) => fn.name);
    for (const wanted of ["maskEmail", "maskPhone", "maskContact"]) assert.ok(names.includes(wanted), `${wanted} is one of them (${names.join(", ")})`);
    assert.ok(MASK_PIECES.length >= 40);
    const result = timeMasks(helper, LIMIT_FOR_A_MASK);
    if (process.env.REDACTION_TIMING_TABLE) for (const line of maskTable(result, path.basename(helperPath))) console.log(`# ${line}`);
    assert.deepEqual(result.over, []);
    /* and what each of them says of a text longer than a contact: a fixed mask and its length - nothing of it */
    assert.equal(helper.CONTACT_MAX, 256);
    for (const fn of maskFunctions(helper)) {
        for (const piece of MASK_PIECES) {
            const long = piece.repeat(Math.ceil(257 / piece.length)).slice(0, 257);
            assert.equal(fn.run(long), "*****(257 chars)", `${fn.name} of 257 characters of ${JSON.stringify(piece)}`);
        }
        assert.equal(fn.run([1, 2, 3]), "*****", `${fn.name} of a list`);
        assert.equal(fn.run({ email: "ada@example.com" }), "*****", `${fn.name} of an object`);
    }
});
