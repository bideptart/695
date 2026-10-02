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
 * REDACTION_TIMING_TABLE=1 prints, for every rule, its slowest piece at each size.
 */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import * as ours from "./requestLogRedaction.ts";

const here = path.dirname(path.resolve(process.argv[1]));
const { pieces, timeRules, timeAtTheCeiling, table } = createRequire(path.join(here, "requestLogRedaction.timing.test.ts"))(path.resolve(here, "../../test/adversarial.cjs"));
const LIMIT_AT_5_MB = Number(process.env.REDACTION_TIMING_LIMIT_MS || 500);
const LIMIT_AT_THE_CEILING = Number(process.env.REDACTION_CEILING_LIMIT_MS || 250);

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
    assert.ok(pieces().length > 200, `${pieces().length} pieces`);
    const result = timeRules(ours, LIMIT_AT_5_MB);
    if (process.env.REDACTION_TIMING_TABLE) for (const line of table(result, "requestLogRedaction.ts")) console.log(`# ${line}`);
    assert.deepEqual(result.over, []);
});

test(`NEGATIVE CONTROL: the whole redaction of any such text at the ceiling - the most one request can cost - takes no more than ${LIMIT_AT_THE_CEILING} ms, and a character more is not searched`, () => {
    assert.equal(ours.SCAN_MAX, 256 * 1024);
    const { worst, searched } = timeAtTheCeiling(ours, LIMIT_AT_THE_CEILING);
    if (process.env.REDACTION_TIMING_TABLE) console.log(`# the whole redaction at the ceiling (${ours.SCAN_MAX} characters): slowest ${worst.ms.toFixed(0)} ms, ${worst.piece}`);
    assert.deepEqual(searched, []);
    assert.ok(worst.ms <= LIMIT_AT_THE_CEILING, `${Math.round(worst.ms)} ms on ${worst.piece}`);
});
