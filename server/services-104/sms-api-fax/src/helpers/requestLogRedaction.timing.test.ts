/**
 * How long each rule of this service's log redaction takes on text made to be
 * slow. No database, no network:
 *   node --experimental-strip-types src/helpers/requestLogRedaction.timing.test.ts
 *
 * The request logger runs the rules on the event loop, on whatever a request
 * carried. In default-api's copy two rules took time that grew with the square
 * of the text (a megabyte of "eyJaaaaaaaaa-" was a minute); the rules here are
 * that copy's, one for one, and this is the same test that copy has:
 *
 *   EVERY rule this module exports - the very functions redactLogText runs,
 *   and the learning of names that goes before them - on EVERY piece of
 *   test/adversarial.cjs, repeated to 1 MB and to 5 MB. None may take more
 *   than 500 ms at 5 MB.
 *
 * and the whole of redactLogText on every piece at exactly its ceiling - what
 * one request can cost at most - may not take more than 250 ms.
 * What that promises and what it does not is said in default-api's copy of this
 * test (fax-settlement/test/redaction-timing.test.cjs): the pieces are the
 * texts somebody thought of; the promise that does not rest on them is the
 * ceiling.
 * And every function this module exports that masks a person's address or
 * number, on long runs of each character a contact is made of, at 100 kB, 1 MB
 * and 5 MB: none may take more than 50 ms.
 * REDACTION_TIMING_TABLE=1 prints, for every rule, its slowest piece at each size.
 */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import * as ours from "./requestLogRedaction.ts";

const here = path.dirname(path.resolve(process.argv[1]));
const { pieces, timeRules, timeAtTheCeiling, timeStoredLine, timeWithheld, table, maskFunctions, timeMasks, maskTable, MASK_PIECES } = createRequire(path.join(here, "requestLogRedaction.timing.test.ts"))(path.resolve(here, "../../test/adversarial.cjs"));
const LIMIT_AT_5_MB = Number(process.env.REDACTION_TIMING_LIMIT_MS || 500);
const LIMIT_AT_THE_CEILING = Number(process.env.REDACTION_CEILING_LIMIT_MS || 250);
const LIMIT_FOR_A_MASK = Number(process.env.REDACTION_MASK_LIMIT_MS || 50);

test("the module exports its rules, and they are the ones redactLogText runs", () => {
    assert.ok(Array.isArray(ours.RULES) && ours.RULES.length >= 15, "RULES");
    assert.equal(new Set(ours.RULES.map((rule) => rule.name)).size, ours.RULES.length, "every rule has a name of its own");
    for (const sample of ['{"password":"x","otp":1,"blob":"eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.c2lnbmF0dXJl"}', "GET /api/media/direct/c-1/fax/document-one.pdf?token=abc 200 and document-one.pdf again",
        "[MASTER_OTP] bypass used email=ada.lovelace@example.com device=d", "card 4242 4242 4242 4242 Bearer abcdefghijklmnopqrstuvwxyz"]) {
        let out = sample;
        const names = ours.learnedNames(sample);
        for (const rule of ours.RULES) out = rule.run(out, names);
        assert.equal(out, ours.redactLogText(sample), sample);
        assert.notEqual(out, sample);
    }
});

test(`NEGATIVE CONTROL: no rule takes more than ${LIMIT_AT_5_MB} ms on 5 MB of any piece of text made to be slow`, () => {
    assert.ok(pieces().length > 500, `${pieces().length} pieces`);
    const result = timeRules(ours, LIMIT_AT_5_MB);
    if (process.env.REDACTION_TIMING_TABLE) for (const line of table(result, "requestLogRedaction.ts")) console.log(`# ${line}`);
    assert.deepEqual(result.over, []);
    const LIMIT_FOR_A_STORED_LINE = Number(process.env.REDACTION_STORED_LIMIT_MS || 2000);
    const stored = timeStoredLine(ours, result, LIMIT_FOR_A_STORED_LINE);
    if (process.env.REDACTION_TIMING_TABLE) console.log(`# the whole redaction of a stored line of 5 MB (no ceiling): slowest ${stored.ms.toFixed(0)} ms, ${stored.piece}`);
    assert.ok(stored.ms <= LIMIT_FOR_A_STORED_LINE, `${Math.round(stored.ms)} ms for a stored line of 5 MB of ${stored.piece}`);
});

test(`NEGATIVE CONTROL: the whole redaction of any such text at the ceiling - the most one request can cost - takes no more than ${LIMIT_AT_THE_CEILING} ms, and a character more is not searched`, () => {
    assert.equal(ours.SCAN_MAX, 256 * 1024);
    const { worst, searched } = timeAtTheCeiling(ours, LIMIT_AT_THE_CEILING);
    if (process.env.REDACTION_TIMING_TABLE) console.log(`# the whole redaction at the ceiling (${ours.SCAN_MAX} characters): slowest ${worst.ms.toFixed(0)} ms, ${worst.piece}`);
    assert.deepEqual(searched, []);
    assert.ok(worst.ms <= LIMIT_AT_THE_CEILING, `${Math.round(worst.ms)} ms on ${worst.piece}`);
    const withheld = timeWithheld(ours, LIMIT_FOR_A_MASK);
    if (process.env.REDACTION_TIMING_TABLE) console.log(`# an entry of 5 MB withheld, its head read: slowest ${withheld.worst.ms.toFixed(1)} ms, ${withheld.worst.piece}`);
    assert.deepEqual(withheld.searched, []);
    assert.ok(withheld.worst.ms <= LIMIT_FOR_A_MASK, `${Math.round(withheld.worst.ms)} ms on ${withheld.worst.piece}`);
});

test(`NEGATIVE CONTROL: no function that masks a person's address or number takes more than ${LIMIT_FOR_A_MASK} ms on 5 MB of anything - no ceiling stands before them`, () => {
    const names = maskFunctions(ours).map((fn: { name: string }) => fn.name);
    for (const wanted of ["maskEmail", "maskPhone", "maskContact"]) assert.ok(names.includes(wanted), `${wanted} is one of them (${names.join(", ")})`);
    assert.ok(MASK_PIECES.length >= 40);
    const result = timeMasks(ours, LIMIT_FOR_A_MASK);
    if (process.env.REDACTION_TIMING_TABLE) for (const line of maskTable(result, "requestLogRedaction.ts")) console.log(`# ${line}`);
    assert.deepEqual(result.over, []);
    for (const fn of maskFunctions(ours)) {
        for (const piece of MASK_PIECES) {
            const long = piece.repeat(Math.ceil(257 / piece.length)).slice(0, 257);
            assert.equal(fn.run(long), "*****(257 chars)", `${fn.name} of 257 characters of ${JSON.stringify(piece)}`);
        }
        assert.equal(fn.run([1, 2, 3]), "*****", `${fn.name} of a list`);
    }
});
