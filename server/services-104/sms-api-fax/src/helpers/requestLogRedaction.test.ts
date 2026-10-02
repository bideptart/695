/**
 * What the request log may hold. No database, no network:
 *   node --experimental-strip-types src/helpers/requestLogRedaction.test.ts
 *
 * Two things are tested. That this service's rules ARE default-api's: one
 * table of inputs is put through both files and what comes out is compared
 * character for character. And what this service's logger adds to them.
 *
 * default-api's file is server/services-104/fax-settlement/requestLogRedaction.js
 * in the repository this module is kept in. Run from there - as CI does - it is
 * found beside this module. Run in a copy of the service's source it is not
 * there, unless FAX_REDACTION_REFERENCE says where it is: with nothing to
 * compare with, the comparison says so and is skipped.
 *
 * Every "secret" below is made up for this file.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import * as ours from "./requestLogRedaction.ts";

const { MASK, WITHHELD, bodyForLog, isSecretKey, looksLikeCardNumber, maskedCopy, redactLogText, requestBodyForLog, responseBodyForLog } = ours;

/* Put together here so that no line of this file looks like a real key to a
   secret scanner. The shape is a Telnyx API key's: KEY, 32 hex, "_", 22 letters. */
const KEY_ID = ["KEY", "0193A4B5C6D7", "E8F90A1B2C3D", "4E5F6071"].join("");
const KEY_SECRET = ["qWertYuiop", "AsdfGhjkl", "Zxc"].join("");
const FAKE_KEY = `${KEY_ID}_${KEY_SECRET}`;
const made = (...parts: string[]) => parts.join("_");

/* --- the two services hide the same things ----------------------------------- */

const here = path.dirname(path.resolve(process.argv[1]));
const named = process.env.FAX_REDACTION_REFERENCE;
const referencePath = named || path.resolve(here, "../../../fax-settlement/requestLogRedaction.js");
const referenceThere = fs.existsSync(referencePath);
const theirs: any = referenceThere ? createRequire(path.join(here, "requestLogRedaction.test.ts"))(referencePath) : null;

const NAMES = [
    "password", "new_password", "confirmPassword", "PASSWORD", "passwd", "passcode",
    "otp", "OTP", "email_otp", "verifyOtp", "otp_code", "loginOTP", "totp", "hotplug", "laptop", "option", "optOut",
    "client_secret", "clientSecret", "secret", "webhook_secret", "token", "access_token", "refreshToken", "device_token",
    "authorization", "Authorization", "card_number", "cardNumber", "cvc", "cvv", "card_cvc",
    "api_key", "apiKey", "APIKey", "private_key", "privateKey", "securityCode", "security_code", "x-secure-code", "secureCode",
    "telnyx_details", "telnyxDetails", "TELNYX_DETAILS", "telnyx_api_key", "telnyxApiKey", "telnyx_fax_connection_id",
    "mediaUrl", "storedMediaUrl", "originalMediaUrl", "previewUrl", "media_url", "original_media_url", "preview_url", "media_urls", "media", "url", "fileName", "file_name",
    "from", "to", "pageCount", "fax_rate", "idempotency_key", "payment_intent", "amount", "name", "details", "telnyx",
    "credential", "Credential", "credentials", "googleCredential", "google_credential", "X-Amz-Credential", "accredited", "incredible", "credit", "credentialing", "id_token", "idToken",
    "", " ", "a".repeat(200), "ключ", "to-ken", "t.o.k.e.n", "tokens", "secretary", "keynote",
];
const NAME_INPUTS: unknown[] = [...NAMES, null, undefined, 0, 12, true, {}, [], ["token"], { toString() { throw new Error("no name"); } }];

const DOC_COMPANY = "c0000000-0000-4000-8000-000000000001";
const DOC = `https://api.example.com/api/media/direct/${DOC_COMPANY}/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf`;
/* Made up for this file: three runs of base64url, the shape of a signed token (an ID token, a session's). */
const SIGNED = ["eyJhbGciOiJSUzI1NiIsImtpZCI6Im1hZGUtdXAifQ", "eyJlbWFpbCI6ImFkYUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBZGEifQ", "c2lnbmF0dXJlLW1hZGUtdXAtZm9yLXRoaXMtZmlsZQ"].join(".");
const TEXTS = [
    /* A fax document's address: plain, as a field, escaped, inside another address, and what must be left alone. */
    `GET /api/media/direct/${DOC_COMPANY}/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf HTTP/1.1 200`,
    `{"storedMediaUrl":"${DOC}","mediaUrl":"${DOC}","previewUrl":null,"media_url":"https://s3.example/f.pdf?X-Amz-Signature=abc","original_media_url":"https://s3.example/f.pdf","preview_url":"https://s3.example/p.png"}`,
    JSON.stringify({ data: JSON.stringify({ link: DOC, storedMediaUrl: DOC }) }),
    `GET /redirect?next=${encodeURIComponent(DOC)}&x=1`,
    `GET /api/media/direct/${DOC_COMPANY}/video_recording/meet.mp4 and /api/media/direct/${DOC_COMPANY}/recording/call.mp3 and /api/media/direct/upload/url`,
    `${DOC} twice ${DOC}`,
    /* The same document in the forms the platform uses inside itself, and what only looks like one. */
    `{"endpoint":"direct/${DOC_COMPANY}/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf","error":"AxiosError: Request failed with status code 404","level":"error"}`,
    `{"level":"info","message":"Media server call successful: http://localhost:3005/api/v1/direct/${DOC_COMPANY}/video_recording/room-7731_1790000000-442.mp4","responseStatus":200}`,
    `Media server call failed endpoint: direct/${DOC_COMPANY}/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf status 404`,
    `endpoint=direct/${DOC_COMPANY}/video_recording/room-7731_1790000000-442.mp4`,
    `GET /x?next=${encodeURIComponent(`http://localhost:3005/api/v1/direct/${DOC_COMPANY}/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf`)}&y=1 200`,
    `GET /x?endpoint=${encodeURIComponent(`direct/${DOC_COMPANY}/video_recording/room-7731_1790000000-442.mp4`)} 200`,
    JSON.stringify({ data: JSON.stringify({ endpoint: `direct/${DOC_COMPANY}/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf` }) }),
    `direct/${DOC_COMPANY}/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf`,
    `GET /redirect/${DOC_COMPANY}/fax/contract-of-sale.pdf 200`, `GET /api/indirect/${DOC_COMPANY}/fax/contract-of-sale.pdf 200`,
    `{"endpoint":"direct/${DOC_COMPANY}/recording/call-1.mp3"}`, `{"endpoint":"direct/upload/url"}`, `{"endpoint":"direct/${DOC_COMPANY}/fax/"}`, `{"endpoint":"direct/${DOC_COMPANY}/fax/*****"}`,
    /* A document's file name, wherever else the same entry carries it; and a stored fax's name on its own. */
    `Request: POST h/api/v1/webhook/meeting/save-recording - Body: {"meetingId":"m-1","fileName":"room-7731_1790000000-442.mp4","url":"https://h/api/media/direct/${DOC_COMPANY}/video_recording/room-7731_1790000000-442.mp4"}\nResponse: 200 - Body: {"data":{"name":"room-7731_1790000000-442.mp4","size":10}}`,
    `Request: POST h/api/fax/send - Body: {"from":"+12125550100","to":"+12125550101","mediaUrl":"*****","pageCount":1,"fileName":"21281509-aaaa-4bbb-8ccc-0123456789ab.pdf"}`,
    '{"stored":"21281509-AAAA-4BBB-8CCC-0123456789AB.TIFF","other":"21281509-aaaa-4bbb-8ccc-0123456789ab.tif","id":"21281509-aaaa-4bbb-8ccc-0123456789ab","avatar":"21281509-aaaa-4bbb-8ccc-0123456789ab.png","x":"21281509-aaaa-4bbb-8ccc-0123456789ab.pdfx"}',
    '{"fileName":"contract.pdf","file_name":"Invoice 2026-10.pdf","stored":"*****.pdf"}',
    `{"link":"/api/media/direct/${DOC_COMPANY}/fax/a.pdf","note":"see a.pdf and data.pdf"}`,
    Array.from({ length: 80 }, (_, i) => `/api/media/direct/${DOC_COMPANY}/fax/document-number-${i}.pdf`).join(" ") + " document-number-3.pdf document-number-79.pdf",
    /* A name too short to be learned is still hidden in its address, plain and encoded. */
    `{"endpoint":"direct/${DOC_COMPANY}/fax/a.pdf"}`, `GET /x?endpoint=direct%2F${DOC_COMPANY}%2Ffax%2Fa.pdf&y=1 200`,
    `GET /x?next=http%3A%2F%2Flocalhost%3A3005%2Fapi%2Fv1%2Fdirect%2F${DOC_COMPANY}%2Fvideo_recording%2Fr.mp4 200`,
    /* What a sign-in with Google posts, and a signed token under any name. */
    `Request: POST IP: 203.0.113.9 URL: h/api/auth/google - Body: {"credential":"${SIGNED}","device_id":"d-1"}`,
    `credential=${SIGNED}&g_csrf_token=abc123`, `GET /cb?credential=${SIGNED}&state=1 200`, JSON.stringify({ data: JSON.stringify({ credential: SIGNED }) }),
    `{"blob":"${SIGNED}"}`, `signed in with ${SIGNED} at noon`, `{"data":{"session":{"value":"${SIGNED}"}}}`, `${SIGNED}.${SIGNED}`,
    '{"note":"eyJ is how base64 of a JSON object begins"}', '{"half":"eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9"}', '{"v":"1.2.3"}', '{"credential":"*****"}', '{"credential":null,"credentials":{"a":1},"accredited":"yes"}',
    /* The line written when the support sign-in code is used. */
    "2026-10-02T15:17:02: [MASTER_OTP] bypass used email=ada.lovelace@example.com device=7f3c2a10-0000-4000-8000-00000000d001 ip=203.0.113.9 env=production",
    "[MASTER_OTP] settings changed by=ops@example.com ip=203.0.113.9 enabled=true ips=2", "[MASTER_OTP] bypass used email=a*****@example.com device=d ip=1.2.3.4",
    "[MASTER_OTP] rejected: correct code, ip not allowed ip=203.0.113.9 allowlist_size=2 production=true", "sign-in email=ada.lovelace@example.com ok", '{"email":"ada.lovelace@example.com"}',
    "[MASTER_OTP] bypass used email= device=d", "[MASTER_OTP] bypass used email=not-an-address device=d", "[MASTER_OTP] changed by=unknown ip=x\nnext line by=bob@example.com",
    "[MFA_REQUIRED] trusted-device skip refused email=ada.lovelace@example.com device=d-1", "[TRUSTED_DEVICE] otp skipped email=ada.lovelace@example.com device=d-1 verified_at=Fri Oct 02 2026 days=30",
    "[ADMIN_ACCESS] allowlist saved by=ops@example.com ip=203.0.113.9 count=2", "[OTHER_TAG] something email=ada.lovelace@example.com", "MASTER_OTP bypass used email=ada.lovelace@example.com",
    /* The carrier's key: as an object, as text, escaped, in the address, twice, and beside other things. */
    `Request: POST host/api/v1/fax/send - Body: {"from":"+12125550100","to":"+14155550199","telnyx_details":{"telnyx_api_key":"${FAKE_KEY}","telnyx_fax_connection_id":"3061048511446386562"}}`,
    `{"telnyx_details":"*****","to":"+14155550199"}`,
    `{"telnyx_api_key":"${FAKE_KEY}"}`,
    `{"note":"the key is ${FAKE_KEY}, keep it"}`,
    `{"note":"escaped \\"${FAKE_KEY}\\" inside"}`,
    `Authorization: Bearer ${FAKE_KEY}`,
    `host/api/v1/fax/send?telnyx_api_key=${FAKE_KEY}&to=%2B14155550199`,
    `${FAKE_KEY} and again ${FAKE_KEY}`,
    `${KEY_ID}`, `${KEY_ID}_short`, `KEY_${KEY_SECRET}`, `MONKEY${KEY_ID.slice(3)}_${KEY_SECRET}`, `key${KEY_ID.slice(3)}_${KEY_SECRET}`,
    `{"telnyx_details":{"telnyx_api_key":"k","telnyx_fax_connection_id":"c"}}`,
    `{"telnyx_details":null}`, `{"telnyx_details":17}`, `{"telnyx_details":"text"}`, `{"telnyx_details":[1,2]}`, `{"telnyxDetails":{"a":1}}`,
    /* Stripe, as default-api's own tests have it. */
    'Response: 200 - Body: {"success":true,"data":{"result":{"payment_intent":"pi_3QxTestAbc123_secret_Zk9ExampleExample","amount":5.79}}}',
    '{"setup":"seti_1QxTestAbc_secret_Pq7ExampleExample"}',
    "URL: host/api/pay/return?payment_intent=pi_3QxAbc&payment_intent_client_secret=pi_3QxAbc_secret_Zk9Example&redirect_status=succeeded - Body: {}",
    "confirm with pi_3QxAbc_secret_Zk9Example now, or pi_3QxDef_secret_Other99 later",
    '{"payment_intent":"pi_3QxTestAbc123","setup_intent":"seti_1QxTestAbc","status":"requires_capture"}',
    `key ${made("sk", "live", "51ExampleExample")} used`, `key ${made("sk", "test", "51ExampleExample")} used`,
    `${made("rk", "live", "51ExampleExample")} and ${made("whsec", "ExampleExample12")}`,
    '{"note":"Authorization: Bearer abcdefghijklmnop.1234567890"}', "Bearer short",
    /* Names, in JSON text and in the address. */
    '{"password":"hunter2","new_password":"x","confirmPassword":"y","otp":"123456","email_otp":482913,"hotplug":"yes"}',
    '{"token":"abc","access_token":"def","refreshToken":"ghi","apiKey":"jkl","api_key":"mno","secret":"pqr","note":"token"}',
    '{"password":"*****","otp":"*****"}', '{"password" : "spaced" , "otp":  7}', '{"password":null,"otp":true,"token":[1],"secret":{"a":1}}',
    '{"pass\\"word":"odd name","to\\\\ken":"odd"}', '{"PASSWORD":"UP","Otp":"1"}',
    "host/api/v1/sms/list?securityCode=open-sesame&page=2", "host/x?token=abc&otp=123456&to=%2B1415&secure_code=zzz#frag",
    "host/x?token=*****&page=1", "host/x?hotplug=1&laptop=2", "a=1&password=p%40ss&b=2", "?otp=", "?otp", "&=x",
    /* Signed addresses: what makes the link work is hidden, in an address and nowhere else. */
    '{"success":true,"data":{"result":{"url":"https://bucket.example/c/fax/3f2b.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE%2F20261002%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261002T090000Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0","file_name":"3f2b.pdf"}}}',
    "PUT https://bucket.example/c/fax/3f2b.pdf?X-Amz-Security-Token=FwoGZXIvYXdzExample%2F%2F&X-Amz-Signature=abcdef0123456789 done",
    "https://files.example/preview.pdf?AWSAccessKeyId=AKIDEXAMPLE&Expires=1790000000&Signature=dGhpcyBpcyBub3QgcmVhbA%3D%3D",
    "https://carrier.example/media/in.pdf?sig=Zm9vYmFyYmF6&exp=1790000000", "https://carrier.example/media/in.pdf?exp=1790000000&SIG=Zm9vYmFyYmF6#page=1",
    '{"note":"open \\"https://files.example/p.pdf?Signature=dGhpcw%3D%3D&x=1\\" today"}',
    '{"preview":"https:\\/\\/files.example\\/p.pdf?X-Amz-Signature=abcdef0123\\u0026x=1"}',
    "https://files.example/p.pdf?Signature=*****&x=1", "https://files.example/p.pdf?sig=", "https://files.example/p.pdf?signature_id=7&design=2&sign=ok",
    /* A field of a body called `signature` is somebody's sign-off, not a secret. */
    '{"signature":"Kind regards, Alice","sig":"A.","Signature":"Bob","message":"x-amz-signature is a header"}',
    "signature=Kind+regards&sig=A", "Signature: dGhpcw==", "x?a=1&X-Amz-SignedHeaders=host&X-Amz-Expires=3600",
    /* Card numbers: real schemes with a valid check digit, and long numbers that are not cards. */
    "card 4242424242424242 was used", "card 4242 4242 4242 4242 was used", "card 4242-4242-4242-4242", "amex 378282246310005",
    "5555555555554444 and 2223003122003222 and 6011111111111117 and 3530111333300000",
    "not a card: 4242424242424241, 1234567812345678, 12125550100, 1759400000000, 306104851144638656",
    "x4242424242424242", "4242424242424242x", "+4242424242424242", "id_4242424242424242", "4242424242424242.5",
    '{"card_number":"4242424242424242","cvc":"123","cvv":456}',
    /* Nothing secret: left exactly as it is. */
    "", " ", "\n", "plain text", '{"from":"+12125550100","to":"+14155550199","pageCount":7}', "Response: 200 - Body: undefined",
    '{"success":false,"error":{"message":"Limit must be a whole number from 1 to 200"}}',
    "unbalanced {\"password\":\"abc", "\"password\":", '{"a":"b\\"c","password":"q\\"r"}', "\u0000\u2028 odd bytes \ud83d\ude00 token=abc",
    `${"x".repeat(5000)}"token":"abc"${"y".repeat(5000)}`,
];
const TEXT_INPUTS: unknown[] = [...TEXTS, null, undefined, 42, true, { a: 1 }, ["token=abc"], { toString() { throw new Error("no text"); } }];

const BODY_INPUTS: unknown[] = [
    undefined, null, "", "text", 7, true, { a: 1, telnyx_details: { telnyx_api_key: FAKE_KEY } }, [1, 2],
    Buffer.from('{"a":1,"password":"p"}'), Buffer.from("not json"), Buffer.from(""), Buffer.from("[1,2,3]"), Buffer.from("null"),
    new Uint8Array([123, 125]), new Uint8Array(1024 * 1024 + 1), Buffer.alloc(1024 * 1024, 49),
];

const CARD_INPUTS = [
    "4242424242424242", "4242424242424241", "378282246310005", "371449635398431", "5555555555554444", "2223003122003222",
    "6011111111111117", "3530111333300000", "1234567812345678", "12125550100", "", "abc", "4242 4242 4242 4242", "42424242424242424",
];

/* Thousands of made names: each word, written every way, with everything that can stand before and after it. */
const WORD_NAMES: string[] = (() => {
    const before = ["", "a", "z", "A", "Z", "1", "_", "-", ".", "x_", "email_", "verify", "VERIFY", "aB", "AB", "A1", "\u00e9", "my.", "user[", "%5B"];
    const after = ["", "s", "S", "x", "X", "1", "_", "_code", "Code", "CODE", "C", "Cd", "CDe", "-x", ".x", "]", "\u00e9", "s_at"];
    const cased = (word: string): string[] => {
        const all = new Set([word, word.toUpperCase(), word[0].toUpperCase() + word.slice(1)]);
        if (word.length <= 4) for (let mask = 0; mask < 2 ** word.length; mask += 1) all.add(Array.from(word).map((letter, i) => ((mask >> i) & 1 ? letter.toUpperCase() : letter)).join(""));
        else for (let i = 0; i < word.length; i += 1) all.add(word.slice(0, i) + word[i].toUpperCase() + word.slice(i + 1));
        return Array.from(all);
    };
    const names: string[] = [];
    for (const word of ["otp", "totp", "credential", "credentials", "hotplug", "footprint", "slot"]) {
        for (const written of cased(word)) for (const lead of before) for (const tail of after) names.push(`${lead}${written}${tail}`);
    }
    return names;
})();

test("this service's rules are default-api's: every input comes out of both the same, character for character",
    { skip: referenceThere ? false : `default-api's requestLogRedaction.js is not here to compare with (${referencePath})` }, () => {
        assert.equal(ours.MASK, theirs.MASK);
        assert.equal(ours.WITHHELD, theirs.WITHHELD);
        for (const name of NAME_INPUTS) assert.equal(isSecretKey(name), theirs.isSecretKey(name), `isSecretKey(${String(JSON.stringify(name)).slice(0, 60)})`);
        for (const text of TEXT_INPUTS) {
            const [mine, other] = [redactLogText(text), theirs.redactLogText(text)];
            assert.equal(typeof mine, "string");
            assert.ok(mine === other, `redactLogText differs for ${String(JSON.stringify(text)).slice(0, 80)}`);
        }
        for (const body of BODY_INPUTS) {
            assert.deepEqual(bodyForLog(body), theirs.bodyForLog(body));
            assert.equal(JSON.stringify(bodyForLog(body)), JSON.stringify(theirs.bodyForLog(body)));
        }
        for (const digits of CARD_INPUTS) assert.equal(looksLikeCardNumber(digits), theirs.looksLikeCardNumber(digits), digits);

        /* Every name against every way a value is written, in a body and in the address. */
        const values = ['"abc"', "123", "true", "null", `"${FAKE_KEY}"`, '"pi_3QxAbc_secret_Zk9Example"', '"4242424242424242"', '{"inner":"x"}', '["x"]', '"*****"', '""'];
        let compared = 0;
        for (const name of NAMES) {
            for (const value of values) {
                const texts = [
                    `{"first":1,${JSON.stringify(name)}:${value},"last":"z"}`,
                    `host/api/v1/x?first=1&${name}=${value.replace(/"/g, "")}&last=z`,
                    `{"outer":{${JSON.stringify(name)} : ${value}}}`,
                ];
                for (const text of texts) {
                    assert.ok(redactLogText(text) === theirs.redactLogText(text), `redactLogText differs for ${text.slice(0, 120)}`);
                    compared += 1;
                }
            }
        }
        assert.equal(compared, NAMES.length * values.length * 3);

        /* A person's address and number, as a line may carry them. */
        assert.equal(ours.CONTACT_MAX, theirs.CONTACT_MAX);
        for (const value of ["+12125550100", "(212) 555-0100", "88811", "unknown", "", null, undefined, 12125550100, "ada.lovelace@example.com", "a@x.com,b.c@y.org", "+1 212 555 0100; ada@example.com", "to ada@example.com now", "*****0100", "a*****@example.com",
            "  ada@example.com ,\t+12125550100 ; ", `${"a".repeat(244)}@example.com`, `${"a".repeat(245)}@example.com`, " ".repeat(300), `ada@example.com,${" ".repeat(20000)},+12125550100`, {}, [], ["ada@example.com"], true, 10n]) {
            assert.equal(ours.maskPhone(value), theirs.maskPhone(value), `maskPhone(${String(value).slice(0, 40)})`);
            assert.equal(ours.maskContact(value), theirs.maskContact(value), `maskContact(${String(value).slice(0, 40)})`);
            assert.equal(ours.maskEmail(value), theirs.maskEmail(value), `maskEmail(${String(value).slice(0, 40)})`);
        }
        /* The same rules, by name and in the same order; the same ceiling; and the same answer for a text over it. */
        assert.deepEqual(ours.RULES.map((rule) => rule.name), theirs.RULES.map((rule: { name: string }) => rule.name));
        assert.equal(ours.LEARNING.name, theirs.LEARNING.name);
        assert.equal(ours.SCAN_MAX, theirs.SCAN_MAX);
        const long = `{"password":"p"}${" ".repeat(ours.SCAN_MAX)}`;
        assert.ok(redactLogText(long) === theirs.redactLogText(long) && ours.redactStoredLogText(long) === theirs.redactStoredLogText(long));
        /* ...and, of an entry that begins as a request's does, the same head kept: which request it was, and nothing of its bodies */
        const pad = "x".repeat(ours.SCAN_MAX);
        for (const entry of [
            `\n[2026-10-02T10:00:00.000Z] Request: POST IP: 203.0.113.5 URL: h/api/media/direct/${DOC_COMPANY}/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf?token=abc - Body: {"n":"${pad}"}\n[2026-10-02T10:00:00.120Z] Response: 422 - Body: {}\n`,
            `[2026-10-02T10:00:00.000Z] Request: POST sms.example.test/api/v1/fax/send - Body: {"n":"${pad}"}\n`,
            `\n[2026-10-02T10:00:00.000Z] Request: POST IP: 1.2.3.4 URL: h/api/x y - Body: ${pad}\n`, `\n[2026-10-02T10:00:00.000Z] Request: GET IP: ::1 URL: h/x - Body: {}\n${pad}`,
        ]) assert.ok(redactLogText(entry) === theirs.redactLogText(entry), `redactLogText differs for an entry over the ceiling: ${entry.slice(0, 80)}`);
        assert.equal(redactLogText(`[2026-10-02T10:00:00.000Z] Request: POST sms.example.test/api/v1/fax/send?securityCode=abc - Body: {"n":"${pad}"}\n`).replace(/\d+ bytes/, "N bytes"),
            "[withheld: N bytes, too long to scan] 2026-10-02T10:00:00.000Z POST sms.example.test/api/v1/fax/send\n");
        /* Every made name, and every piece of the text made to be slow (a few kB of each), through both. */
        for (const name of WORD_NAMES) {
            assert.equal(isSecretKey(name), theirs.isSecretKey(name), name);
            const text = `{"${name}":"v-1"} ?${name}=v-1`;
            assert.ok(redactLogText(text) === theirs.redactLogText(text), `redactLogText differs for ${text}`);
        }
        const slow = createRequire(path.join(here, "requestLogRedaction.test.ts"))(path.resolve(here, "../../test/adversarial.cjs"));
        for (const { name, piece } of slow.pieces()) {
            const text = slow.repeated(piece, 4096);
            assert.ok(redactLogText(text) === theirs.redactLogText(text), `redactLogText differs for 4 kB of ${name}`);
        }
    });

test("NEGATIVE CONTROL: a text longer than the ceiling is not searched at all - it is written as its length, and nothing of it", () => {
    assert.equal(ours.SCAN_MAX, 256 * 1024);
    const secret = '"password":"hunter2-made-up"';
    const within = `{${secret},"pad":"${"x".repeat(ours.SCAN_MAX - secret.length - 11)}"}`;
    assert.equal(within.length, ours.SCAN_MAX);
    assert.ok(redactLogText(within).startsWith(`{"password":"${MASK}","pad":"xxx`), "at the ceiling an entry is searched as ever");
    const over = `${within} `;
    assert.equal(redactLogText(over), `[withheld: ${over.length} bytes, too long to scan]`);
    assert.equal(redactLogText(`\n${over}\n`), `\n[withheld: ${over.length + 2} bytes, too long to scan]\n`);
    assert.equal(redactLogText(redactLogText(over)), redactLogText(over));
    const stored = ours.redactStoredLogText(over);
    assert.equal(stored.includes("hunter2"), false);
    assert.equal(stored.length, over.length - "hunter2-made-up".length + MASK.length);
});

test("a name is secret in text exactly when isSecretKey says so: a word of the name, never a part of another word", () => {
    let made = 0, secret = 0;
    for (const name of WORD_NAMES) {
        const wanted = isSecretKey(name);
        made += 1; if (wanted) secret += 1;
        assert.equal(redactLogText(`{"a":1,"${name}":"v-1","b":2}`), wanted ? `{"a":1,"${name}":"${MASK}","b":2}` : `{"a":1,"${name}":"v-1","b":2}`, `JSON: ${name}`);
        if (/^[A-Za-z0-9_.-]+$/.test(name)) assert.equal(redactLogText(`{\\"${name}\\":\\"v-1\\"}`), wanted ? `{\\"${name}\\":\\"${MASK}\\"}` : `{\\"${name}\\":\\"v-1\\"}`, `escaped JSON: ${name}`);
        if (/^[A-Za-z0-9_.%[\]-]+$/.test(name)) assert.equal(redactLogText(`GET /x?a=1&${name}=v-1&b=2 200`), wanted ? `GET /x?a=1&${name}=${MASK}&b=2 200` : `GET /x?a=1&${name}=v-1&b=2 200`, `address: ${name}`);
    }
    assert.ok(made > 10000 && secret > 500 && secret < made / 2, `${made} names, ${secret} of them secret`);
});

test("the comparison with default-api's rules must not be skipped where it was asked for", () => {
    /* Whoever names the file wants the comparison. A name that leads nowhere is a mistake, not a reason to skip. */
    if (named) assert.equal(referenceThere, true, `FAX_REDACTION_REFERENCE names a file that is not there: ${named}`);
});

/* --- the carrier's key --------------------------------------------------------- */

test("the carrier's credentials are a secret by name, and the key is one by its shape", () => {
    for (const name of ["telnyx_details", "telnyxDetails", "telnyx_api_key", "telnyxApiKey", "api_key"]) assert.equal(isSecretKey(name), true, name);
    /* The fax application's id is not a credential on its own; it is hidden with the object it arrives in. */
    for (const name of ["telnyx_fax_connection_id", "from", "to", "pageCount", "idempotency_key"]) assert.equal(isSecretKey(name), false, name);

    /* Whatever the field is called and however it is quoted, the secret part does not survive. */
    for (const text of [`{"anything":"${FAKE_KEY}"}`, `note: ${FAKE_KEY}.`, `\\"${FAKE_KEY}\\"`, `x?k=${FAKE_KEY}`, `${FAKE_KEY}${"\n"}${FAKE_KEY}`]) {
        const out = redactLogText(text);
        assert.equal(out.includes(KEY_SECRET), false, out);
        assert.equal(out.includes(KEY_ID), false, out);
        /* Its first characters stay: they say which key it was. */
        assert.equal(out.includes(`${KEY_ID.slice(0, 9)}${MASK}`), true, out);
    }
    assert.equal(redactLogText(`{"anything":"${FAKE_KEY}"}`), `{"anything":"${KEY_ID.slice(0, 9)}${MASK}"}`);
});

test("a body is logged with the carrier's credentials replaced by the mask, and the body itself is not touched", () => {
    const details = { telnyx_api_key: FAKE_KEY, telnyx_fax_connection_id: "3061048511446386562" };
    const body = { from: "+12125550100", to: "+14155550199", pageCount: 7, telnyx_details: details, password: "p", nested: { list: [{ access_token: "t", keep: 1 }] } };
    const before = JSON.stringify(body);

    const logged: any = requestBodyForLog(body);
    assert.deepEqual(logged, {
        from: "+12125550100", to: "+14155550199", pageCount: 7, telnyx_details: MASK, password: MASK, nested: { list: [{ access_token: MASK, keep: 1 }] },
    });
    /* The handler runs next, on the request as it arrived: the same objects, holding what they held. */
    assert.equal(JSON.stringify(body), before);
    assert.equal(body.telnyx_details, details);
    assert.equal(body.telnyx_details.telnyx_api_key, FAKE_KEY);
    /* And nothing of the copy is the request's own: writing to the copy cannot reach the handler. */
    assert.notEqual(logged, body);
    assert.notEqual(logged.nested, body.nested);
    assert.notEqual(logged.nested.list, body.nested.list);
    assert.notEqual(logged.nested.list[0], body.nested.list[0]);

    /* The line the logger writes, as it writes it. */
    const line = redactLogText(`[2026-10-02T09:00:00.000Z] Request: POST localhost:3004/api/v1/fax/send - Body: ${JSON.stringify(logged)}\n`);
    assert.equal(line.includes(KEY_SECRET) || line.includes(KEY_ID) || line.includes("3061048511446386562"), false, line);
    assert.equal(line.includes(`"telnyx_details":"${MASK}"`), true);
    assert.equal(line.includes(`"to":"+14155550199"`), true, "an ordinary field is still there to be read");
});

test("what the service's own logger did before would have written the key", () => {
    /* The negative control: the logger as it was - a copy of the top of the body, `password` hidden - on the same request. */
    const body: any = { to: "+14155550199", password: "p", telnyx_details: { telnyx_api_key: FAKE_KEY } };
    const asItWas = { ...body };
    if (asItWas?.password) asItWas.password = "*****";
    assert.equal(JSON.stringify(asItWas).includes(FAKE_KEY), true);
    assert.equal(JSON.stringify(requestBodyForLog(body)).includes(FAKE_KEY), false);
});

test("a request with no body is logged as it always was, and one that cannot be read is not logged at all", () => {
    assert.deepEqual(requestBodyForLog(undefined), {});
    assert.deepEqual(requestBodyForLog(null), {});
    assert.deepEqual(requestBodyForLog({}), {});
    assert.deepEqual(requestBodyForLog([{ token: "t" }, 2]), [{ token: MASK }, 2]);
    assert.equal(requestBodyForLog("text"), "text");
    /* A raw body that is JSON is read and masked by name; one that is not is only measured. */
    assert.deepEqual(requestBodyForLog(Buffer.from(`{"telnyx_details":{"telnyx_api_key":"${FAKE_KEY}"},"to":"+1415"}`)), { telnyx_details: MASK, to: "+1415" });
    assert.equal(requestBodyForLog(Buffer.from("not json")), "[raw body, 8 bytes]");

    /* Deeper than any body is, or pointing at itself: nothing of it is written. */
    const loop: any = { a: 1 };
    loop.self = loop;
    assert.equal(maskedCopy(loop), "[body withheld: it could not be read for the log]");
    let deep: any = { telnyx_details: { telnyx_api_key: FAKE_KEY } };
    for (let i = 0; i < 100; i += 1) deep = { inner: deep };
    assert.equal(JSON.stringify(maskedCopy(deep)).includes("KEY"), false);
    /* A date is not a bag of fields. */
    const at = new Date("2026-10-02T09:00:00.000Z");
    assert.equal(JSON.stringify(maskedCopy({ at })), '{"at":"2026-10-02T09:00:00.000Z"}');
});

test("a response is logged as it was sent unless it holds a secret-named field, and then with the field hidden", () => {
    const plain = '{"success":true,"data":{"message":"Success","result":{"total":0,"rows":[]}}}';
    assert.equal(responseBodyForLog(plain), plain);
    assert.equal(responseBodyForLog(Buffer.from(plain)), plain);
    /* Not a character of an ordinary answer changes - not its spacing, and not a number too big to be read back exactly. */
    const exact = '{ "id": 12345678901234567890 , "ratio": 1.0 }';
    assert.equal(responseBodyForLog(exact), exact);
    for (const other of ["OK", "", "<html></html>", "{not json", undefined, null, 17]) assert.equal(responseBodyForLog(other), other);

    const telling = `{"success":true,"data":{"telnyx_details":{"telnyx_api_key":"${FAKE_KEY}","telnyx_fax_connection_id":"306"},"to":"+1415"}}`;
    assert.equal(responseBodyForLog(telling), `{"success":true,"data":{"telnyx_details":"${MASK}","to":"+1415"}}`);
    assert.equal(responseBodyForLog(Buffer.from(telling)), `{"success":true,"data":{"telnyx_details":"${MASK}","to":"+1415"}}`);
    /* A key under a name that says nothing is caught afterwards, in the finished text. */
    const quiet = `{"data":{"note":"${FAKE_KEY}"}}`;
    assert.equal(responseBodyForLog(quiet), quiet);
    assert.equal(redactLogText(`Response: 200 - Body: ${responseBodyForLog(quiet)}`).includes(KEY_SECRET), false);
});

test("what makes a signed address work is hidden; the address, and a body's `signature`, are left to be read", () => {
    const signed = "https://bucket.example/c/fax/3f2b.pdf?X-Amz-Credential=AKIDEXAMPLE%2Fs3&X-Amz-Expires=3600&X-Amz-Signature=0f1e2d3c4b5a6978";
    assert.equal(redactLogText(`Response: 200 - Body: {"url":"${signed}","file_name":"3f2b.pdf"}`),
        `Response: 200 - Body: {"url":"https://bucket.example/c/fax/3f2b.pdf?X-Amz-Credential=${MASK}&X-Amz-Expires=3600&X-Amz-Signature=${MASK}","file_name":"3f2b.pdf"}`);
    assert.equal(redactLogText("https://files.example/p.pdf?Expires=1790000000&Signature=dGhpcw%3D%3D"), `https://files.example/p.pdf?Expires=1790000000&Signature=${MASK}`);
    assert.equal(redactLogText("https://carrier.example/in.pdf?sig=Zm9vYmFy&exp=1"), `https://carrier.example/in.pdf?sig=${MASK}&exp=1`);
    /* Inside a string inside a string, the value ends at the backslash before the closing quote. */
    assert.equal(redactLogText('{"note":"open \\"https://f.example/p.pdf?Signature=dGhpcw\\" today"}'), `{"note":"open \\"https://f.example/p.pdf?Signature=${MASK}\\" today"}`);
    /* Not in an address: left exactly as it is. */
    for (const plain of ['{"signature":"Kind regards, Alice","sig":"A."}', "signature=Kind+regards", "Signature: dGhpcw=="]) assert.equal(redactLogText(plain), plain);
});

test("a fax document's address does not reach the log: the file part of our own address, and the fields that carry one, ours and the carrier's", () => {
    const company = "c0000000-0000-4000-8000-000000000001";
    const file = "21281509-aaaa-4bbb-8ccc-0123456789ab.pdf";
    const ours = `https://api.example.com/api/media/direct/${company}/fax/${file}`;
    const carrier = "https://s3.amazonaws.com/faxes-prod/9f8e/in.pdf";
    for (const name of ["mediaUrl", "storedMediaUrl", "originalMediaUrl", "previewUrl", "media_url", "original_media_url", "preview_url"]) assert.equal(isSecretKey(name), true, name);
    /* what default-api sends with a fax, as this service's logger sees it */
    assert.deepEqual(requestBodyForLog({ from: "+12125550100", to: "+14155550199", mediaUrl: ours, pageCount: 2, fileName: "contract.pdf" }),
        { from: "+12125550100", to: "+14155550199", mediaUrl: MASK, pageCount: 2, fileName: "contract.pdf" });
    /* a carrier event, and a list answered to default-api */
    assert.deepEqual(requestBodyForLog({ data: { payload: { fax_id: "f-1", media_url: carrier, original_media_url: carrier, preview_url: `${carrier}.png` } } }),
        { data: { payload: { fax_id: "f-1", media_url: MASK, original_media_url: MASK, preview_url: MASK } } });
    const answer = JSON.stringify({ success: true, data: { result: { rows: [{ faxId: "f-1", storedMediaUrl: ours, originalMediaUrl: carrier, previewUrl: null, pageCount: 2 }] } } });
    const logged = redactLogText(`Response: 200 - Body: ${responseBodyForLog(answer)}`);
    assert.equal(logged.includes(file) || logged.includes("faxes-prod"), false, logged);
    /* and wherever the address is plain text */
    assert.equal(redactLogText(`Request: GET host/api/media/direct/${company}/fax/${file} - Body: {}`), `Request: GET host/api/media/direct/${company}/fax/${MASK} - Body: {}`);
    assert.equal(redactLogText(`{"note":"sent ${ours} today"}`), `{"note":"sent https://api.example.com/api/media/direct/${company}/fax/${MASK} today"}`);
    /* a file's name on its own, and other media, are left to be read */
    for (const plain of ['{"fileName":"contract.pdf","file_name":"3f2b.pdf"}', `GET /api/media/${company}/recording/call.mp3`]) assert.equal(redactLogText(plain), plain);
});

test("NEGATIVE CONTROL: the gaps the first hour of the logs showed are closed here as they are in default-api", () => {
    const FILE = "21281509-aaaa-4bbb-8ccc-0123456789ab.pdf";
    /* the document's address in the forms the platform uses inside itself */
    assert.equal(redactLogText(`{"endpoint":"direct/${DOC_COMPANY}/fax/${FILE}","error":"x"}`), `{"endpoint":"direct/${DOC_COMPANY}/fax/${MASK}","error":"x"}`);
    assert.equal(redactLogText(`call: http://localhost:3005/api/v1/direct/${DOC_COMPANY}/video_recording/room-7731_1790000000-442.mp4 ok`), `call: http://localhost:3005/api/v1/direct/${DOC_COMPANY}/video_recording/${MASK} ok`);
    assert.equal(redactLogText("GET /redirect/acme/fax/contract-of-sale.pdf 200"), "GET /redirect/acme/fax/contract-of-sale.pdf 200", "`direct` inside another word is not it");
    /* ...and with no `direct/` before it: the company's id, the kind of document, the file - typed, encoded, and its name learned */
    assert.equal(redactLogText(`GET /api/media/${DOC_COMPANY}/video_recording/room-7731_1790000000-442.webm 200`), `GET /api/media/${DOC_COMPANY}/video_recording/${MASK} 200`);
    assert.equal(redactLogText(`{"key":"${DOC_COMPANY}/fax/${FILE}","next":"x%2F${DOC_COMPANY}%2Fvideo_recording%2Fr.mp4&y"}`), `{"key":"${DOC_COMPANY}/fax/${MASK}","next":"x%2F${DOC_COMPANY}%2Fvideo_recording%2F${MASK}&y"}`);
    assert.equal(redactLogText(`{"name":"room-7731_1790000000-442.webm","path":"/api/media/${DOC_COMPANY}/video_recording/room-7731_1790000000-442.webm"}`),
        `{"name":"${MASK}","path":"/api/media/${DOC_COMPANY}/video_recording/${MASK}"}`);
    for (const plain of ["GET /api/media/acme/video_recording/room-1.webm 200", `GET /api/media/${DOC_COMPANY}/recording/call-1.mp3 200`, `{"company":"${DOC_COMPANY}","kind":"video_recording"}`]) assert.equal(redactLogText(plain), plain);
    assert.equal(redactLogText(`GET /x?endpoint=direct%2F${DOC_COMPANY}%2Ffax%2Fa.pdf&y=1 200`), `GET /x?endpoint=direct%2F${DOC_COMPANY}%2Ffax%2F${MASK}&y=1 200`, "a short name, in the encoded form");
    /* the file's name beside its address, and a stored fax's name on its own */
    assert.equal(redactLogText(`{"fileName":"room-7731_1790000000-442.mp4","url":"/api/media/direct/${DOC_COMPANY}/video_recording/room-7731_1790000000-442.mp4"}`),
        `{"fileName":"${MASK}","url":"/api/media/direct/${DOC_COMPANY}/video_recording/${MASK}"}`);
    assert.equal(redactLogText(`{"mediaUrl":"${MASK}","fileName":"${FILE}","faxId":"21281509-aaaa-4bbb-8ccc-0123456789ab"}`), `{"mediaUrl":"${MASK}","fileName":"${MASK}.pdf","faxId":"21281509-aaaa-4bbb-8ccc-0123456789ab"}`);
    assert.equal(redactLogText('{"fileName":"contract.pdf"}'), '{"fileName":"contract.pdf"}');
    /* Google's credential by its name, and a signed token under any name */
    for (const name of ["credential", "credentials", "googleCredential"]) assert.equal(isSecretKey(name), true, name);
    for (const name of ["accredited", "credit", "fileName", "name"]) assert.equal(isSecretKey(name), false, name);
    assert.equal(redactLogText(`{"credential":"${SIGNED}","device_id":"d-1"}`), `{"credential":"${MASK}","device_id":"d-1"}`);
    assert.equal(redactLogText(`{"blob":"${SIGNED}"}`), `{"blob":"${MASK}"}`);
    assert.deepEqual(maskedCopy({ credential: SIGNED, device_id: "d-1" }), { credential: MASK, device_id: "d-1" });
    /* the support sign-in line: who it was stays traceable, the address does not */
    assert.equal(ours.maskEmail("ada.lovelace@example.com"), `a${MASK}@example.com`);
    assert.equal(redactLogText("[MASTER_OTP] bypass used email=ada.lovelace@example.com device=d ip=203.0.113.9"), `[MASTER_OTP] bypass used email=a${MASK}@example.com device=d ip=203.0.113.9`);
    assert.equal(redactLogText('{"email":"ada.lovelace@example.com"}'), '{"email":"ada.lovelace@example.com"}');
    if (theirs) for (const value of ["ada.lovelace@example.com", "a@b.co", "", "x", null, undefined, 12, `a${MASK}@example.com`, "two words@example.com"]) assert.equal(ours.maskEmail(value), theirs.maskEmail(value));
});

test("the code an internal call is let in by is hidden in the address and in a body", () => {
    assert.equal(redactLogText("Request: POST localhost:3004/api/v1/sms/list?securityCode=open-sesame&page=2 - Body: {}"),
        `Request: POST localhost:3004/api/v1/sms/list?securityCode=${MASK}&page=2 - Body: {}`);
    assert.deepEqual(requestBodyForLog({ securityCode: "open-sesame", page: 2 }), { securityCode: MASK, page: 2 });
});

test("an entry that cannot be checked is withheld, never written as it is", () => {
    const out = redactLogText({ toString() { throw new Error("no text"); } });
    assert.equal(out, WITHHELD);
    assert.equal(redactLogText(undefined), "undefined");
});
