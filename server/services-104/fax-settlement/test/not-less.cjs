/* NOT LESS THAN BEFORE. Two copies of the log rules - an earlier one, and this
 * one - are given the same texts, each with one made-up value in it; wherever
 * the earlier copy hid the value, this one must hide it too.
 *
 *   node not-less.cjs <the earlier requestLogRedaction.js> [<this one>]
 *
 * The name rules were written again twice in October 2026 (so that a name is
 * read once, and none of them can be made slow), and "the same names, read
 * another way" is exactly the kind of change that quietly stops hiding
 * something. apply-log-redaction.sh runs this against the helper the live
 * tree HAS, before it replaces it: the texts are made here - thousands of
 * names, written every way, in JSON, in escaped JSON and in an address - and
 * no value of the live system's is read.
 *
 * It prints counts, and the first few texts this copy leaves a value in that
 * the earlier one hid; exit 1 if there is one.
 */
"use strict";
const path = require("node:path");

const VALUE = "hunter2MadeUp9Z";
const NUMBER = "771904882615";

/* The names: every fragment and word the rules go by, written every way, with what can stand before, inside and after. */
function names() {
    const parts = ["password", "passwd", "passcode", "secret", "token", "authorization", "api_key", "apikey", "private_key", "privatekey", "card_number", "cardnumber", "cvv", "cvc",
        "security_code", "securitycode", "secure_code", "securecode", "telnyx_details", "media_url", "preview_url", "otp", "totp", "credential", "credentials"];
    const separators = ["_", "", "-", ".", " ", "+", "%", "[", "]", "=", "&", ":", "/", "!", "\t", "__", "é"];
    const before = ["", "x_", "my", "new", "a.b[", "%5B", "A", "1", "user ", "X-Amz-", "a".repeat(60), "a".repeat(79), "a".repeat(81), "a".repeat(120)];
    const after = ["", "_y", "s", "]", "2", "Code", "_at", " id", "a".repeat(60), "a".repeat(79), "a".repeat(81), "a".repeat(120)];
    const cased = (word) => [word, word.toUpperCase(), word[0].toUpperCase() + word.slice(1), word.replace(/_(.)/g, (found, letter) => letter.toUpperCase()), word.replace(/(^|_)(.)/g, (found, lead, letter) => letter.toUpperCase())];
    const all = new Set();
    for (const part of parts) {
        const forms = new Set(cased(part));
        if (part.includes("_")) for (const separator of separators) for (const form of cased(part)) forms.add(form.replace(/_/g, separator));
        for (const form of forms) for (const lead of before) for (const tail of after) all.add(`${lead}${form}${tail}`);
    }
    /* names that are NOT secret, to see that the comparison is not vacuous */
    for (const plain of ["email", "hotplug", "footprint", "slotPosition", "page", "did_number", "name", "amount"]) all.add(plain);
    return [...all];
}

/* Each name in every kind of text the rules read, with the value where a value stands. */
function texts(name) {
    const out = [];
    if (!/["\\\n]/.test(name)) {
        out.push(`{"a":1,"${name}":"${VALUE}","b":2}`, `{"${name}" : "${VALUE}"}`, `{"${name}":\t"${VALUE}"}`, `{"${name}":${NUMBER}}`, `{"${name}": ${NUMBER} ,"b":2}`, `{"x":{"${name}":"${VALUE}"}}`,
            `{\\"${name}\\":\\"${VALUE}\\"}`, `{\\"a\\":1,\\"${name}\\" : \\"${VALUE}\\"}`, `{"data":"{\\"${name}\\":\\"${VALUE}\\",\\"b\\":2}"}`);
    }
    if (!/[\s"'#]/.test(name) || / /.test(name)) {
        out.push(`GET /x?a=1&${name}=${VALUE}&b=2 200`, `host/api/x?${name}=${VALUE}`, `a=1&${name}=${VALUE}`, `POST /x?${name}=${NUMBER}&b=2`);
    }
    return out;
}

function compare(earlier, later) {
    const result = { names: 0, texts: 0, hiddenBefore: 0, hiddenNow: 0, lost: [] };
    for (const name of names()) {
        result.names += 1;
        for (const text of texts(name)) {
            result.texts += 1;
            const value = text.includes(VALUE) ? VALUE : NUMBER;
            const before = earlier.redactLogText(text);
            const now = later.redactLogText(text);
            const wasHidden = !before.includes(value);
            const isHidden = !now.includes(value);
            if (wasHidden) result.hiddenBefore += 1;
            if (isHidden) result.hiddenNow += 1;
            if (wasHidden && !isHidden) result.lost.push(text.length > 160 ? `${text.slice(0, 157)}...` : text);
        }
    }
    return result;
}

module.exports = { compare, names, texts, VALUE, NUMBER };

if (require.main === module) {
    const [earlierPath, laterPath] = process.argv.slice(2);
    if (!earlierPath) { console.error("usage: node not-less.cjs <the earlier requestLogRedaction.js> [<this one>]"); process.exit(2); }
    const earlier = require(path.resolve(earlierPath));
    const later = require(laterPath ? path.resolve(laterPath) : path.join(__dirname, "..", "requestLogRedaction.js"));
    const result = compare(earlier, later);
    for (const text of result.lost.slice(0, 12)) console.log(`not ok - the earlier copy hid the value in this and the later one does not: ${text}`);
    console.log(`${result.texts} texts of ${result.names} names: the earlier copy hid the value in ${result.hiddenBefore}, this one in ${result.hiddenNow}; hidden before and NOT now: ${result.lost.length}`);
    console.log(`# tests 1`); console.log(`# pass ${result.lost.length ? 0 : 1}`); console.log(`# fail ${result.lost.length ? 1 : 0}`);
    process.exit(result.lost.length ? 1 : 0);
}
