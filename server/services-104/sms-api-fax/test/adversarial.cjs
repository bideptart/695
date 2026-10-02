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

/* SHAPES: something once, and then a run of something else to the end - what
   a repeated piece cannot be. Found by the second review, which put a secret
   FRAGMENT into a name of eighty characters and a megabyte of spaces after
   it: the rule tried the spaces again for every place in the name the
   fragment began at. So: names packed with a fragment or a word (in JSON, in
   escaped JSON, in an address), each followed by a run of what may stand
   between a name and its value; long runs of what a rule looks BEHIND itself
   for; and runs of percent-encoded text. */
const PACKED = (word, length) => word.repeat(Math.ceil(length / word.length)).slice(0, length);
const SHAPES = [];
for (const word of ["cvc", "otp", "Otp", "OTP", "token", "password", "api_key", "credential"]) {
    const name = PACKED(word, 80);
    for (const [after, called] of [[" ", "spaces"], ["\t", "tabs"], ["\n", "line ends"], [" \t", "spaces and tabs"], [": ", "colons"], ['"', "quotes"], ['\\"', "escaped quotes"], ["a", "letters"]]) {
        SHAPES.push({ name: `a JSON name packed with ${word}, then ${called}`, head: `{"${name}"`, piece: after });
        SHAPES.push({ name: `an escaped JSON name packed with ${word}, then ${called}`, head: `{\\"${name}\\"`, piece: after });
    }
    for (const [after, called] of [["%", "percent signs"], ["%2F", "encoded slashes"], ["a", "letters"], ["_", "underscores"], ["[]", "brackets"], [" ", "spaces"], ["=", "equals signs"], ["&", "ampersands"]]) {
        SHAPES.push({ name: `an address name packed with ${word}, then ${called}`, head: `GET /x?${name}`, piece: after });
    }
    /* ...and the same name over and over, each with a little of what follows it */
    SHAPES.push({ name: `JSON names packed with ${word}, each with spaces after it`, head: "", piece: `"${name}"${" ".repeat(120)}` });
    SHAPES.push({ name: `escaped JSON names packed with ${word}, each with spaces after it`, head: "", piece: `\\"${name}\\"${" ".repeat(120)}` });
    SHAPES.push({ name: `address names packed with ${word}, each with percent signs after it`, head: "", piece: `&${name}${"%".repeat(120)}` });
    SHAPES.push({ name: `JSON names packed with ${word}, never closed`, head: "", piece: `"${name}` });
    SHAPES.push({ name: `JSON names packed with ${word}, each with a value never closed`, head: "", piece: `"${name}":"` });
}
/* what a rule looks behind itself for, in long runs before the thing itself */
for (const [run, called] of [["a", "letters"], ["0", "digits"], ["f", "hex"], ["-", "dashes"], ["_", "underscores"], [".", "dots"], ["%", "percent signs"], ["\\", "backslashes"], ["0c0ffee5-", "the beginning of an id"], ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "ids"]]) {
    for (const [thing, what] of [["eyJaaaaaaaaa.eyJaaaaaaaaa.aaaaaaaaa", "a signed token"], [`${UUID}.pdf`, "a stored fax's name"], ["4242424242424242", "a card number"], ["/fax/a.pdf", "a document"], ["%2Ffax%2Fa.pdf", "an encoded document"], ['"otp":"1"', "a name"], ["direct/c/fax/a.pdf", "an address"]]) {
        SHAPES.push({ name: `${what} after each of ${called}`, head: "", piece: `${run}${thing}` });
    }
    SHAPES.push({ name: `a run of ${called}, then everything a rule looks for`, head: 'eyJaaaaaaaaa.eyJaaaaaaaaa.aaaaaaaaa 4242424242424242 "otp":"1" ?token=a direct/c/fax/a.pdf ', piece: run });
}
/* percent-encoded text, in runs */
for (const piece of ["%2F", "%25", "%5B%5D", "%20", "%2Ffax", "%2F%2F", "a%2F", "&%2F", "?%5Ba%5D=", "&a%5Bb%5D", "direct%2F%2F", `${UUID}%2F`, `${UUID}%2F%2F`, "%2Fdirect", "%", "%%", "%2", "%2f"]) {
    SHAPES.push({ name: `encoded ${JSON.stringify(piece)}`, head: "", piece });
}

/** Every piece, named: [{ name, piece, head }] - `head` stands once, before the piece is repeated. */
function pieces() {
    const all = [];
    for (const piece of BEGINNINGS) all.push({ name: `the beginning ${JSON.stringify(piece)}`, piece, head: "" });
    for (const piece of RUNS) all.push({ name: `a run of ${JSON.stringify(piece)}`, piece, head: "" });
    for (const piece of NESTED) all.push({ name: `nested ${JSON.stringify(piece)}`, piece, head: "" });
    for (const shape of SHAPES) all.push(shape);
    return all;
}

/** A piece repeated - after `head`, if there is one - to exactly `length` characters. */
function repeated(piece, length, head = "") {
    if (head.length >= length) return head.slice(0, length);
    return head + piece.repeat(Math.ceil((length - head.length) / piece.length)).slice(0, length - head.length);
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
    for (const { name, piece, head } of all) {
        const small = repeated(piece, 64 * 1024, head);
        const one = repeated(piece, MB, head);
        const five = repeated(piece, 5 * MB, head);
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
    for (const { name, piece, head } of pieces()) {
        /* (a sixteenth of it first: what is too slow there is not run on the whole) */
        const part = repeated(piece, Math.floor(helper.SCAN_MAX / 16), head);
        let took = timed(() => helper.redactLogText(part), limit);
        if (took <= limit / 4) {
            const text = repeated(piece, helper.SCAN_MAX, head);
            took = timed(() => helper.redactLogText(text), limit);
        }
        if (took > worst.ms) worst = { ms: took, piece: name };
        if (!/^\n?\[withheld: \d+ bytes, too long to scan\]\n?$/.test(helper.redactLogText(repeated(piece, helper.SCAN_MAX + 1, head)))) searched.push(name);
    }
    return { worst, searched };
}

/** The whole redaction of a line ALREADY ON DISK (no ceiling) at 5 MB, on the
    pieces that were each rule's slowest: the slowest of them. What the scrub
    of stored logs can cost for one line, as far as this list knows. */
function timeStoredLine(helper, result, limit) {
    const byName = new Map(pieces().map((one) => [one.name, one]));
    let worst = { ms: 0, piece: "" };
    for (const name of new Set([...result.worst.values()].map((row) => row.five.piece))) {
        const one = byName.get(name);
        if (!one) continue;
        const text = repeated(one.piece, 5 * MB, one.head);
        const took = timed(() => helper.redactStoredLogText(text), limit);
        if (took > worst.ms) worst = { ms: took, piece: name };
    }
    return worst;
}

/** An entry LONGER than the ceiling that begins as an entry of the request log
    does - the head the logger kept is read from it - with, after each
    beginning, 5 MB of what that reading looks for. The slowest. */
function timeWithheld(helper, limit) {
    const stamp = "[2026-10-02T10:00:00.000Z]";
    const heads = [`\n${stamp} Request: POST `, `\n${stamp} Request: POST IP: `, `\n${stamp} Request: POST IP: 203.0.113.5 URL: `, `\n${stamp} Request: POST IP: 203.0.113.5 URL: h/api/x`,
        `\n${stamp} Request: POST IP: 203.0.113.5 URL: h/api/x - Body: `, `\n${stamp} Request: POST IP: 203.0.113.5 URL: h/api/x - Body: {}\n${stamp} Response: `, `${stamp} Request: POST h/api/x`];
    const runs = [" ", "\n", "a", "?", "/", " URL: ", " - Body: ", "IP: ", "\n[", `\n${stamp} Response: 200 - Body: `, `${stamp} Request: POST `, "direct/c/fax/a.pdf ", "%2F", "]"];
    let worst = { ms: 0, piece: "" };
    const searched = [];
    for (const head of heads) {
        for (const run of runs) {
            const text = repeated(run, 5 * MB, head);
            let out = "";
            const took = timed(() => { out = helper.redactLogText(text); }, limit);
            const name = `${JSON.stringify(head.slice(-24))} then ${JSON.stringify(run.slice(0, 24))}`;
            if (took > worst.ms) worst = { ms: took, piece: name };
            if (!/^\n?\[withheld: \d+ bytes, too long to scan\][^\n]{0,1200}\n?$/.test(out)) searched.push(name);
        }
    }
    return { worst, searched };
}

/** The table: one line for each rule. */
function table(result, what) {
    const lines = [`rule | slowest at 1 MB | slowest at 5 MB   (${result.pieces} pieces, ${result.rules} rules; ${what})`];
    for (const [rule, row] of result.worst) lines.push(`${rule} | ${row.one.ms.toFixed(0)} ms, ${row.one.piece} | ${row.five.ms.toFixed(0)} ms, ${row.five.piece}`);
    return lines;
}

/* --- the functions that mask a person's address or number ---------------------
 *
 * They are called from lines written straight to the process's log, with a
 * value a caller sent (the sender of a text, as the carrier's webhook gives
 * it), and NO ceiling stands before them. One of them once split its text on
 * "spaces, a comma, spaces", and a run of spaces took time that grew with its
 * square. So every one of them is run on long runs of each character a
 * contact is made of, and on mixtures, and on values that are not text at all.
 */
const MASK_PIECES = [
    " ", "\t", ",", ";", "@", "0", "9", "+", "-", ".", "a", "\n", "\r\n", "*",
    " ,", ", ", " , ", " ; ", " ;", ",;", " \t", "\t ,", "  ,  ;  ",
    "a@", "@a", "a@b", "a@b,", "a@b.co ", "a@b.co,", " @ ", "@,", "@ ", ",@",
    "+1 ", "0 ", "0,", "1,2;3 ", "+1 212 555 0100;", "(212) 555-0100, ", "a,b;c ", "ada@example.com, +12125550100; ",
];

/** Every function a helper exports whose name begins `mask` and a capital:
    [{ name, run }]. A function added to the helper is timed without anybody
    remembering to. */
function maskFunctions(helper) {
    return Object.keys(helper).filter((name) => /^mask[A-Z]/.test(name) && typeof helper[name] === "function").sort().map((name) => ({ name, run: helper[name] }));
}

/** Every such function on every piece repeated to 100 kB, 1 MB and 5 MB, and
    on values that are not text. Answers, for each function, its slowest piece
    at each size, and every function and piece over the limit. (20 kB of the
    piece first: what is over the limit there is not run on more.) */
function timeMasks(helper, limit) {
    const functions = maskFunctions(helper);
    const sizes = [100 * 1024, MB, 5 * MB];
    const worst = new Map(functions.map((fn) => [fn.name, sizes.map(() => ({ ms: 0, piece: "" }))]));
    const over = [];
    for (const piece of MASK_PIECES) {
        const name = JSON.stringify(piece);
        const small = repeated(piece, 20 * 1024);
        const texts = sizes.map((size) => repeated(piece, size));
        for (const fn of functions) {
            const atSmall = timed(() => fn.run(small), limit);
            if (atSmall > limit) { over.push(`${fn.name}: ${Math.round(atSmall)} ms on only 20 kB of ${name} - not run on more`); continue; }
            for (let i = 0; i < sizes.length; i += 1) {
                const took = timed(() => fn.run(texts[i]), limit);
                if (took > worst.get(fn.name)[i].ms) worst.get(fn.name)[i] = { ms: took, piece: name };
                if (took > limit) { over.push(`${fn.name}: ${Math.round(took)} ms on ${Math.round(sizes[i] / 1024)} kB of ${name}`); break; }
            }
        }
    }
    /* what is not text: a list of a million things, an object holding megabytes, something that cannot be read */
    const things = [["a list of a million numbers", Array(1e6).fill(7)], ["a list of a million addresses", Array(1e6).fill("a@b.co")], ["an object holding 5 MB", { text: "x".repeat(5 * MB) }],
        ["a thing that cannot be made into text", { toString() { throw new Error("no"); } }]];
    for (const [name, value] of things) {
        for (const fn of functions) {
            const took = timed(() => fn.run(value), limit);
            if (took > limit) over.push(`${fn.name}: ${Math.round(took)} ms on ${name}`);
        }
    }
    return { over, worst, functions: functions.map((fn) => fn.name), pieces: MASK_PIECES.length, sizes };
}

/** The table: one line for each function. */
function maskTable(result, what) {
    const lines = [`function | slowest at 100 kB | slowest at 1 MB | slowest at 5 MB   (${result.pieces} pieces, ${result.functions.length} functions; ${what})`];
    for (const [name, row] of result.worst) lines.push(`${name} | ${row.map((cell) => `${cell.ms.toFixed(2)} ms`).join(" | ")}`);
    return lines;
}

module.exports = { pieces, repeated, timeRules, timeAtTheCeiling, timeStoredLine, timeWithheld, table, maskFunctions, timeMasks, maskTable, BEGINNINGS, RUNS, NESTED, SHAPES, MASK_PIECES };
