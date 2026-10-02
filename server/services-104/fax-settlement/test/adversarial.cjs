/* Text made to be slow to search: what every rule of the log redaction is timed
 * against (redaction-timing.test.cjs). Each entry is a short piece that is
 * repeated until the text is as long as asked.
 *
 * The request logger runs the rules on the event loop, on whatever anybody
 * sends - before they have signed in. A pattern that backtracks takes time
 * that grows with the SQUARE of the text: two of them did (a signed token's
 * and a tagged line's, October 2026), and a body of 200 kB that repeated their
 * first few characters held the whole service for eight seconds. So the pieces
 * here are the things such a pattern trips on:
 *
 *   - the BEGINNING of what each rule looks for, repeated, with and without
 *     the character that makes it almost-but-not match
 *   - long runs of one character out of every class the rules name
 *   - quotes and backslashes, nested, as text that carries JSON inside JSON does
 *
 * A rule added to the helper must have its own beginnings added here.
 */
"use strict";

const UUID = "0c0ffee5-aaaa-4bbb-8ccc-0123456789ab";

/* The beginning of what each rule looks for. */
const BEGINNINGS = [
    /* a payment's client secret; a Stripe key */
    "pi_", "pi_3abc", "pi_3abc_", "pi_3abc_secret", "pi_3abc_secret_", "pi_3abc_secret_x ", "seti_1_secret_", "cs_live_a_secret_",
    "sk_live_", "sk_live_abc ", "sk_test_", "rk_live_", "whsec_", "whsec_abc ",
    /* a bearer token */
    "Bearer ", "Bearer  ", "Bearer abc ", "Bearer\t",
    /* the carrier's key */
    "KEY", "KEY0A1B2C", "KEY0A1B2C3D4E5F60", "KEY0A1B2C3D4E5F60_", "KEY0A1B2C3D4E5F60_abc ",
    /* a signed token */
    "eyJ", "eyJaaaaaaaaa", "eyJaaaaaaaaa-", "eyJaaaaaaaaa_", "eyJaaaaaaaaa.", "eyJaaaaaaaaa.eyJ", "eyJaaaaaaaaa.eyJaaaaaaaaa", "eyJaaaaaaaaa.eyJaaaaaaaaa.", "eyJaaaaaaaaa.eyJaaaaaaaaa.a ",
    "-eyJaaaaaaaaa", "_eyJaaaaaaaaa.",
    /* a secret name in JSON, plain and escaped; in an address */
    '"password', '"password"', '"password":', '"password": ', '"password":"', '"password":"a', '"password":"\\', '"password":"\\"', '"otp":', '"otp":1', '"a_password_b":"',
    '"token":{', '"token":[', '"x":"password', 'password', 'passwordpassword', 'otp', 'otp_', '_otp', 'secret', 'token', 'credential', 'api_key', 'api key', 'card_number', 'media_url',
    '\\"password', '\\"password\\"', '\\"password\\":', '\\"password\\":\\"', '\\"password\\":\\"a', '\\"otp\\": \\"',
    "?token", "?token=", "&token=", "&token=a", "?a.token[b]=", "&%token%=", "?password", "&otp=&",
    /* a signed address */
    "?sig", "?sig=", "&sig=", "&Signature=", "&X-Amz-Signature=", "&X-Amz-Signature=a", "?X-Amz-Credential=", "&X-Amz-Security-Token=",
    /* a document's address, in every form, and its parts */
    "direct", "direct/", "direct/c", "direct/c/", "direct/c/fax", "direct/c/fax/", "direct/c/fax/a ", "direct/c/video_recording/", "/api/media/direct/", "redirect/", "direct/direct/",
    "direct%2F", "direct%2Fc", "direct%2Fc%2F", "direct%2Fc%2Ffax", "direct%2Fc%2Ffax%2F", "direct%2Fc%2Ffax%2Fa ", "%2Fdirect%2F", "%2F", "%2", "%2Ffax%2F", "%2Fvideo_recording%2F",
    `${UUID}`, `${UUID}/`, `${UUID}/fax`, `${UUID}/fax/`, `${UUID}/fax/a `, `${UUID}/video_recording/`, `${UUID}%2F`, `${UUID}%2Ffax%2F`, `${UUID}%2Fvideo_recording%2Fa `,
    "/fax/", "/video_recording/", "fax/", "video_recording/",
    /* a stored fax's name */
    `${UUID}.`, `${UUID}.pd`, `${UUID}.pdf`, `${UUID}.pdfx`, `${UUID}.tif `, "0c0ffee5-", "0c0ffee5-aaaa-", ".pdf", ".pdf ", ".tiff",
    /* a card number */
    "4242", "4242 ", "4242-", "4242 4242 4242 424", "4242424242424242", "4242424242424242 ", "42424242424242424", "4 2 4 2 ", "1-", "1 ",
    /* a person's address on a tagged line */
    "[MASTER_OTP]", "[MASTER_OTP] ", "[MASTER_OTP] email", "[MASTER_OTP] email=", "[MASTER_OTP] email=a", "[MASTER_OTP] email=a@", "[MASTER_OTP] by=", "[MFA_REQUIRED] ", "[TRUSTED_DEVICE] ", "[ADMIN_ACCESS] by=",
    "[MASTER_OTP] email=email=", " email=", " by=", "email=a@b ", "by=a@b ", "@", "a@", "a@b",
];

/* One character out of every class the rules name, and the pairs they join on. */
const RUNS = [
    "a", "A", "z", "0", "9", "f", "F", "_", "-", ".", "~", "+", "/", "=", "%", "&", "?", "#", ":", ",", ";", "@", "*", "'", " ", "\t", "\n", "\r\n",
    "{", "}", "[", "]", "(", ")", "<", ">", "|", "$", "^", "!",
    "a-", "a_", "a.", "a/", "a=", "a&", "a?", "a%", "a b", "0 ", "0-", "0.", "a:", "a,", "aB", "Ab", "aA0", "a0_-", "*****", "***** ", "\"*****\"",
    "é", " ", "😀",
];

/* Quotes and backslashes, nested: JSON, JSON inside a string, and that again. */
const NESTED = [
    '"', '""', '":"', '","', '":', '":"",', '{"a":"b"}', '{"a":', '{"a":{', '[{"a":"b"},', '"a":"b",', '"a" : "b" , ', '"a":1,', '"a":null,', '"a":true,',
    "\\", "\\\\", '\\"', '\\\\"', '\\\\\\"', '"\\', '"\\"', '"\\\\"', '\\"\\"', '\\":\\"', '\\",\\"', '{\\"a\\":\\"b\\"}', '\\"a\\":\\"b\\",', '{\\"a\\":{\\"a\\":',
    '\\\\\\"a\\\\\\":\\\\\\"b\\\\\\",', '"a\\"b":"c\\"d",', "'", "''", "':'", "\\n", "\\u0022", "\\/",
];

/** Every piece, named: [{ name, piece }]. */
function pieces() {
    const all = [];
    for (const piece of BEGINNINGS) all.push({ name: `the beginning ${JSON.stringify(piece)}`, piece });
    for (const piece of RUNS) all.push({ name: `a run of ${JSON.stringify(piece)}`, piece });
    for (const piece of NESTED) all.push({ name: `nested ${JSON.stringify(piece)}`, piece });
    return all;
}

/** A piece repeated to exactly `length` characters. */
function repeated(piece, length) {
    return piece.repeat(Math.ceil(length / piece.length)).slice(0, length);
}

const MB = 1024 * 1024;
const once = (run) => { const from = process.hrtime.bigint(); run(); return Number(process.hrtime.bigint() - from) / 1e6; };
/* A time over three fifths of its limit is taken again, twice, and the best of
   the three counts: a machine that was busy for a moment is not a slow rule.
   (One that is three times over is not taken again: it is not a busy moment.) */
const timed = (run, limit) => {
    let best = once(run);
    for (let again = 0; again < 2 && best > limit * 0.6 && best <= limit * 3; again += 1) best = Math.min(best, once(run));
    return best;
};

/** Every rule of a helper (and the learning of names that goes before them)
    on every piece, repeated to 1 MB and to 5 MB. Answers, for each rule, its
    slowest piece at each size, and every rule and piece over the limit at 5 MB.

    A pattern whose time grows with the square of the text would hold this test
    for hours before 5 MB of it could be timed. So each rule is first run on 64
    kB of the piece, and then on 1 MB: a rule that at 64 kB is already going at
    four times the rate the limit allows (5 MB is eighty times 64 kB), or at
    1 MB at twice that rate, has failed there and is not run on more. */
function timeRules(helper, limitAtFive) {
    const rules = [helper.LEARNING, ...helper.RULES];
    const all = pieces();
    const worst = new Map(rules.map((rule) => [rule.name, { one: { ms: 0, piece: "" }, five: { ms: 0, piece: "" } }]));
    const over = [];
    const limitAtSmall = (limitAtFive / 80) * 4;
    const limitAtOne = (limitAtFive / 5) * 2;
    for (const { name, piece } of all) {
        const small = repeated(piece, 64 * 1024);
        const one = repeated(piece, MB);
        const five = repeated(piece, 5 * MB);
        for (const rule of rules) {
            const row = worst.get(rule.name);
            const atSmall = timed(() => rule.run(small, new Set()), limitAtSmall);
            if (atSmall > limitAtSmall) { over.push(`${rule.name}: ${Math.round(atSmall)} ms on only 64 kB of ${name} (${Math.round(limitAtSmall)} ms allowed) - not run on more`); continue; }
            const atOne = timed(() => rule.run(one, new Set()), limitAtOne);
            if (atOne > row.one.ms) row.one = { ms: atOne, piece: name };
            if (atOne > limitAtOne) { over.push(`${rule.name}: ${Math.round(atOne)} ms on only 1 MB of ${name} (${Math.round(limitAtOne)} ms allowed) - not run on more`); continue; }
            const atFive = timed(() => rule.run(five, new Set()), limitAtFive);
            if (atFive > row.five.ms) row.five = { ms: atFive, piece: name };
            if (atFive > limitAtFive) over.push(`${rule.name}: ${Math.round(atFive)} ms on 5 MB of ${name} (${Math.round(atOne)} ms on 1 MB)`);
        }
    }
    return { over, worst, pieces: all.length, rules: rules.length };
}

/** The whole of redactLogText on every piece repeated to exactly the ceiling -
    the most one request can cost - and, one character longer, not searched. */
function timeAtTheCeiling(helper, limit) {
    let worst = { ms: 0, piece: "" };
    const searched = [];
    for (const { name, piece } of pieces()) {
        /* (a sixteenth of it first: what is too slow there is not run on the whole) */
        const part = repeated(piece, Math.floor(helper.SCAN_MAX / 16));
        let took = timed(() => helper.redactLogText(part), limit);
        if (took <= limit / 4) {
            const text = repeated(piece, helper.SCAN_MAX);
            took = timed(() => helper.redactLogText(text), limit);
        }
        if (took > worst.ms) worst = { ms: took, piece: name };
        if (!/^\n?\[withheld: \d+ bytes, too long to scan\]\n?$/.test(helper.redactLogText(repeated(piece, helper.SCAN_MAX + 1)))) searched.push(name);
    }
    return { worst, searched };
}

/** The table: one line for each rule. */
function table(result, what) {
    const lines = [`rule | slowest at 1 MB | slowest at 5 MB   (${result.pieces} pieces, ${result.rules} rules; ${what})`];
    for (const [rule, row] of result.worst) lines.push(`${rule} | ${row.one.ms.toFixed(0)} ms, ${row.one.piece} | ${row.five.ms.toFixed(0)} ms, ${row.five.piece}`);
    return lines;
}

module.exports = { pieces, repeated, timeRules, timeAtTheCeiling, table, BEGINNINGS, RUNS, NESTED };
