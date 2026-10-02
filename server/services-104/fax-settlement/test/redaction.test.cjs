/* What the request log may hold, on its own. No file, no network:
 *   node --test server/services-104/fax-settlement/test/redaction.test.cjs
 *
 * Every "secret" below is made up for this file.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const redaction = require("../requestLogRedaction.js");

const { redactLogText, isSecretKey, bodyForLog, looksLikeCardNumber, MASK } = redaction;

/* --- Stripe ----------------------------------------------------------------- */

test("a payment's client secret is hidden under any field name; the payment id stays", () => {
    const line = 'Response: 200 - Body: {"success":true,"data":{"result":{"payment_intent":"pi_3QxTestAbc123_secret_Zk9ExampleExample","amount":5.79}}}';
    const out = redactLogText(line);
    assert.equal(out, 'Response: 200 - Body: {"success":true,"data":{"result":{"payment_intent":"pi_3QxTestAbc123_secret_*****","amount":5.79}}}');
    assert.equal(out.includes("Zk9ExampleExample"), false);
});

test("a saved-card setup's client secret is hidden the same way", () => {
    assert.equal(redactLogText('{"setup":"seti_1QxTestAbc_secret_Pq7ExampleExample"}'), '{"setup":"seti_1QxTestAbc_secret_*****"}');
});

test("a client secret is hidden in the address line, in plain text and when it appears twice", () => {
    assert.equal(
        redactLogText("URL: host/api/pay/return?payment_intent=pi_3QxAbc&payment_intent_client_secret=pi_3QxAbc_secret_Zk9Example&redirect_status=succeeded - Body: {}"),
        `URL: host/api/pay/return?payment_intent=pi_3QxAbc&payment_intent_client_secret=${MASK}&redirect_status=succeeded - Body: {}`);
    assert.equal(redactLogText("confirm with pi_3QxAbc_secret_Zk9Example now, or pi_3QxDef_secret_Other99 later"),
        "confirm with pi_3QxAbc_secret_***** now, or pi_3QxDef_secret_***** later");
});

test("a payment id on its own is not a secret and is left readable", () => {
    const line = '{"payment_intent":"pi_3QxTestAbc123","setup_intent":"seti_1QxTestAbc","status":"requires_capture"}';
    assert.equal(redactLogText(line), line);
});

test("Stripe API keys and webhook signing secrets are hidden wherever they turn up", () => {
    /* Put together here so that no line of this file looks like a real key to
       a secret scanner. */
    const made = (...parts) => parts.join("_");
    assert.equal(redactLogText(`key ${made("sk", "live", "51ExampleExample")} used`), "key sk_live_***** used");
    assert.equal(redactLogText(`key ${made("sk", "test", "51ExampleExample")} used`), "key sk_test_***** used");
    assert.equal(redactLogText(`${made("rk", "live", "51ExampleExample")} and ${made("whsec", "ExampleExample12")}`), "rk_live_***** and whsec_*****");
    assert.equal(redactLogText('{"note":"Authorization: Bearer abcdefghijklmnop.1234567890"}'), '{"note":"Authorization: Bearer *****"}');
});

/* --- field names ------------------------------------------------------------- */

test("the names the brief lists are secret, in any spelling", () => {
    for (const name of [
        "password", "new_password", "confirmPassword", "PASSWORD",
        "otp", "OTP", "email_otp", "verifyOtp", "otp_code", "loginOTP", "totp",
        "client_secret", "clientSecret", "secret", "webhook_secret",
        "token", "access_token", "refreshToken", "device_token",
        "authorization", "Authorization",
        "card_number", "cardNumber", "cvc", "cvv", "card_cvc",
        "api_key", "apiKey", "private_key", "passcode",
    ]) {
        assert.equal(isSecretKey(name), true, name);
    }
});

test("ordinary names are not secret, including ones that merely contain 'otp'", () => {
    for (const name of [
        "payment_intent", "email", "amount", "did_number", "page", "limit", "company_uuid", "status",
        "hotplug", "laptop_model", "isotope", "desktop", "notpresent", "card_brand", "last4", "", null, undefined,
    ]) {
        assert.equal(isSecretKey(name), false, String(name));
    }
});

test("a secret name's value is hidden in JSON text, as text or as a number", () => {
    assert.equal(redactLogText('Body: {"email":"a@example.com","otp":"482913","device_id":"d-1"}'),
        `Body: {"email":"a@example.com","otp":"${MASK}","device_id":"d-1"}`);
    assert.equal(redactLogText('{"otp": 482913, "password" : "hunter2 \\"quoted\\"", "ok": true}'),
        `{"otp": "${MASK}", "password" : "${MASK}", "ok": true}`);
    assert.equal(redactLogText('{"client_secret":"abc","nested":{"authorization":"Basic dXNlcjpwYXNz"}}'),
        `{"client_secret":"${MASK}","nested":{"authorization":"${MASK}"}}`);
});

test("a value already hidden stays as it is, and running twice changes nothing more", () => {
    const once = redactLogText('{"token":"abc","payment_intent":"pi_3QxAbc_secret_Zk9Example","card":"4242 4242 4242 4242"}');
    assert.equal(once, `{"token":"${MASK}","payment_intent":"pi_3QxAbc_secret_${MASK}","card":"************4242"}`);
    assert.equal(redactLogText(once), once);
});

test("a secret name in the address line or a form body is hidden; other parameters are not", () => {
    assert.equal(redactLogText("URL: host/api/reset?email=a@example.com&token=abc123def&next=/home - Body: {}"),
        `URL: host/api/reset?email=a@example.com&token=${MASK}&next=/home - Body: {}`);
    assert.equal(redactLogText("URL: host/api/verify?otp=482913 - Body: {}"), `URL: host/api/verify?otp=${MASK} - Body: {}`);
    const plain = "URL: host/api/did/list?page=2&limit=25&search=614 - Body: {}";
    assert.equal(redactLogText(plain), plain);
});

/* --- card numbers ------------------------------------------------------------ */

test("the code the log viewer is opened with is hidden in the address line, however it is spelt", () => {
    /* made up for this file */
    const code = "viewer-code-7Hq2ExampleExample";
    for (const name of ["securityCode", "security_code", "SECURITYCODE", "secureCode", "secure_code"]) {
        assert.equal(isSecretKey(name), true, name);
        assert.equal(redactLogText(`GET /api/didw/logs?${name}=${code}&file=requests-2026-10-02.log 200 3.1 ms 120`),
            `GET /api/didw/logs?${name}=${MASK}&file=requests-2026-10-02.log 200 3.1 ms 120`, name);
        assert.equal(redactLogText(`{"endpoint":"/api/logs?file=a.log&${name}=${code}","level":"error"}`).includes(code), false, name);
    }
    /* and the words either side of it are not secret on their own */
    for (const name of ["security", "code", "country_code", "postal_code", "accountCode", "secure", "security_level"]) assert.equal(isSecretKey(name), false, name);
    assert.equal(redactLogText("GET /api/x?country_code=US&code=1234 200"), "GET /api/x?country_code=US&code=1234 200");
});

test("the carrier's API key is hidden wherever it turns up: by its name, by its shape, and inside text that was escaped", () => {
    /* made up for this file: the shape of a Telnyx key, not a real one */
    const key = "KEY0199A1B2C3D4E5F60718293A4B5C6D7E_zYxWvUtSrQpOnMlKjIhGfE";
    const body = { from: "+12125550100", to: "+14155550199", telnyx_details: { telnyx_api_key: key, telnyx_fax_connection_id: "2791200000000000001" } };
    /* as text: the name hides it */
    const asText = redactLogText(`Request: POST URL: localhost:3003/api/v1/fax/send - Body: ${JSON.stringify(body)}`);
    assert.equal(asText.includes(key), false);
    assert.equal(asText.includes("zYxWvUtSrQpOnMlKjIhGfE"), false);
    assert.equal(asText.includes('"from":"+12125550100"'), true, "the rest of the line is still readable");
    /* escaped inside another string, where a name cannot be matched: the shape hides it */
    const escaped = redactLogText(JSON.stringify({ level: "info", message: "call", data: JSON.stringify(body) }));
    assert.equal(escaped.includes("zYxWvUtSrQpOnMlKjIhGfE"), false);
    /* under a name that says nothing, and bare in a sentence */
    assert.equal(redactLogText(`{"note":"${key}"}`), `{"note":"KEY0199A1${MASK}"}`);
    assert.equal(redactLogText(`sent with ${key} today`), `sent with KEY0199A1${MASK} today`);
    /* in an address line */
    assert.equal(redactLogText(`GET /api/x?k=${key}&page=2 200`).includes("zYxWvUtSrQpOnMlKjIhGfE"), false);
    /* the whole object is secret by its name: the request logger replaces it where it logs an object */
    assert.equal(isSecretKey("telnyx_details"), true);
    assert.equal(isSecretKey("telnyx_api_key"), true);
    assert.equal(isSecretKey("telnyxDetails"), true);
    /* and things that merely start the same way are left alone */
    assert.equal(redactLogText("KEYBOARD_layout_us and KEY123 and a key"), "KEYBOARD_layout_us and KEY123 and a key");
});

test("a signed address keeps its address and loses what makes it work", () => {
    /* made up for this file: the shape of a pre-signed upload address */
    const signature = "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0";
    const credential = "AKIAEXAMPLEEXAMPLE12%2F20261002%2Fus-east-1%2Fs3%2Faws4_request";
    const sessionToken = "IQoJb3JpZ2luX2VjEXAMPLEEXAMPLEEXAMPLE";
    const upload = `https://s3.example.com/bucket/c-1/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=${credential}&X-Amz-Date=20261002T070000Z&X-Amz-Expires=3600&X-Amz-Security-Token=${sessionToken}&X-Amz-Signature=${signature}&X-Amz-SignedHeaders=host`;
    const line = `Response: 200 - Body: {"success":true,"data":{"result":{"url":"${upload}","file_name":"21281509-aaaa-4bbb-8ccc-0123456789ab.pdf"}}}`;
    const out = redactLogText(line);
    for (const secret of [signature, credential, sessionToken]) assert.equal(out.includes(secret), false);
    assert.ok(out.includes(`https://s3.example.com/bucket/c-1/fax/21281509-aaaa-4bbb-8ccc-0123456789ab.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=${MASK}&X-Amz-Date=20261002T070000Z&X-Amz-Expires=3600&X-Amz-Security-Token=${MASK}&X-Amz-Signature=${MASK}&X-Amz-SignedHeaders=host"`), out);
    assert.ok(out.includes('"file_name":"21281509-aaaa-4bbb-8ccc-0123456789ab.pdf"'), "the rest of the line is as it was");
    /* the older kind of signed link, and the short spellings - in an address line and inside a body */
    assert.equal(redactLogText("GET /media/preview.png?AWSAccessKeyId=AKIAEXAMPLE&Expires=1790000000&Signature=abcDEF123%2Bxyz%3D 200"),
        `GET /media/preview.png?AWSAccessKeyId=AKIAEXAMPLE&Expires=1790000000&Signature=${MASK} 200`);
    assert.equal(redactLogText('{"link":"https://carrier.example.com/p/1.png?sig=Zm9vYmFyYmF6&exp=1790000000"}'), `{"link":"https://carrier.example.com/p/1.png?sig=${MASK}&exp=1790000000"}`);
    assert.equal(redactLogText("GET /download?token=abc123def456&page=2 200"), `GET /download?token=${MASK}&page=2 200`);
    for (const name of ["x-amz-signature", "X-AMZ-SIGNATURE", "signature", "SIG"]) assert.equal(redactLogText(`https://h/f?a=1&${name}=secretvalue123&b=2`), `https://h/f?a=1&${name}=${MASK}&b=2`, name);
    /* JSON text that was escaped inside another string: the value still ends where it ends */
    assert.equal(redactLogText(JSON.stringify({ data: JSON.stringify({ url: "https://h/f.pdf?X-Amz-Signature=deadbeefdeadbeef" }) })).includes("deadbeefdeadbeef"), false);
    /* running it twice changes nothing more */
    assert.equal(redactLogText(out), out);
    /* NOT in an address, these names are not secrets: a field of a body is left alone ... */
    assert.equal(redactLogText('{"signature":"Kind regards, Ada","sig":"AA"}'), '{"signature":"Kind regards, Ada","sig":"AA"}');
    assert.equal(isSecretKey("signature"), false);
    /* ... and names that merely contain them are other things */
    assert.equal(redactLogText("GET /x?design=blue&signature_required=yes&assigned=1 200"), "GET /x?design=blue&signature_required=yes&assigned=1 200");
});

test("a card number is hidden down to its last four digits, however it is spaced", () => {
    assert.equal(redactLogText('{"number":"4242424242424242"}'), '{"number":"************4242"}');
    assert.equal(redactLogText("card 4242 4242 4242 4242 exp 12/30"), "card ************4242 exp 12/30");
    assert.equal(redactLogText("card 5555-5555-5555-4444."), "card ************4444.");
    assert.equal(redactLogText("amex 378282246310005 ok"), "amex ***********0005 ok");
});

test("card numbers are told from other long numbers by scheme and check digit", () => {
    assert.equal(looksLikeCardNumber("4242424242424242"), true);
    assert.equal(looksLikeCardNumber("5555555555554444"), true);
    assert.equal(looksLikeCardNumber("2223003122003222"), true);
    assert.equal(looksLikeCardNumber("6011111111111117"), true);
    assert.equal(looksLikeCardNumber("3530111333300000"), true);
    assert.equal(looksLikeCardNumber("378282246310005"), true);
    assert.equal(looksLikeCardNumber("4242424242424241"), false, "wrong check digit");
    assert.equal(looksLikeCardNumber("1727790000000123"), false, "a timestamp-like id");
    assert.equal(looksLikeCardNumber("9999999999999995"), false, "no card scheme starts with 9");
    assert.equal(looksLikeCardNumber("42424242424242"), false, "too short");
    assert.equal(looksLikeCardNumber("4242 4242 4242 4242"), false, "digits only");
});

test("phone numbers, ids, timestamps and amounts are left readable", () => {
    for (const line of [
        '{"from":"+12125550100","to":"+14155550199","did_number":"12125550100"}',
        '{"to":"+4915123456789012"}',
        '{"SMS_ID":"1727790000000123","did_id":"1293384261075731499","created":1727790000000}',
        '{"uuid":"c0000000-0000-4000-8000-000000000001","other":"4242c242-4242-4242-4242-424242424242"}',
        '{"rate":0.4242424242424242,"amount":5.79}',
        "[2026-10-01T06:13:06.676Z] Request: POST IP: 203.0.113.5 URL: host/api/fax/list - Body: {}",
        '{"wrong_check_digit":"4242424242424241","twenty_digits":"42424242424242424242"}',
    ]) {
        assert.equal(redactLogText(line), line);
    }
});

/* --- the request body as the logger sees it ----------------------------------- */

test("a parsed body is handed back as it is - the same object, unchanged", () => {
    const body = { email: "a@example.com", otp: "482913" };
    assert.equal(bodyForLog(body), body);
    assert.deepEqual(body, { email: "a@example.com", otp: "482913" });
    for (const other of [undefined, null, "text", 5, [1, 2]]) assert.equal(bodyForLog(other), other);
});

test("a raw body is described from a copy: parsed when it is JSON, by size when it is not", () => {
    const raw = Buffer.from(JSON.stringify({ type: "payment_intent.succeeded", data: { object: { id: "pi_3QxAbc", client_secret: "pi_3QxAbc_secret_Zk9Example" } } }));
    const before = Buffer.from(raw);
    const described = bodyForLog(raw);
    assert.deepEqual(described, { type: "payment_intent.succeeded", data: { object: { id: "pi_3QxAbc", client_secret: "pi_3QxAbc_secret_Zk9Example" } } });
    assert.ok(raw.equals(before), "the request's own bytes must not change");
    assert.equal(redactLogText(JSON.stringify(described)).includes("Zk9Example"), false);
    assert.equal(bodyForLog(Buffer.from([0xff, 0xd8, 0xff, 0x00])), "[raw body, 4 bytes]");
    assert.equal(bodyForLog(Buffer.alloc(1024 * 1024 + 1, 0x20)), "[raw body, 1048577 bytes]");
});

/* --- a document's address ------------------------------------------------------ */

const COMPANY = "c0000000-0000-4000-8000-000000000001";
const FILE = "21281509-aaaa-4bbb-8ccc-0123456789ab.pdf";
const DOCUMENT = `https://api.example.com/api/media/direct/${COMPANY}/fax/${FILE}`;
const MASKED = `https://api.example.com/api/media/direct/${COMPANY}/fax/${MASK}`;

test("NEGATIVE CONTROL: a fax document's address - the only thing protecting the document - does not reach a log, wherever it turns up", () => {
    const lines = [
        /* the access log, when the carrier fetches it */
        `::ffff:192.76.120.10 - GET /api/media/direct/${COMPANY}/fax/${FILE} HTTP/1.1 200 48213`,
        /* a request log's address line */
        `[2026-10-02T07:00:00.000Z] Request: GET api.example.com/api/media/direct/${COMPANY}/fax/${FILE} - Body: {}`,
        /* in free text, and inside text that was escaped into another string */
        `{"note":"the fax is at ${DOCUMENT}, please look"}`,
        JSON.stringify({ info: { message: "call ok", data: JSON.stringify({ rows: [{ label: "page 1", link: DOCUMENT }] }) } }),
        /* carried inside another address */
        `GET /redirect?next=${encodeURIComponent(DOCUMENT)}&x=1 200`,
        /* twice on one line */
        `${DOCUMENT} and again ${DOCUMENT}`,
    ];
    for (const line of lines) {
        const out = redactLogText(line);
        assert.equal(out.includes(FILE), false, out);
        assert.equal(out.includes("21281509"), false, out);
        assert.ok(out.includes(COMPANY), "whose document it was stays readable");
        assert.equal(redactLogText(out), out, "running it twice changes nothing more");
    }
    assert.equal(redactLogText(`GET /api/media/direct/${COMPANY}/fax/${FILE} 200`), `GET /api/media/direct/${COMPANY}/fax/${MASK} 200`);
    assert.equal(redactLogText(`{"link":"${DOCUMENT}"}`), `{"link":"${MASKED}"}`);
    /* a meeting recording is served with no sign-in too */
    assert.equal(redactLogText(`GET /api/media/direct/${COMPANY}/video_recording/meet-2026-10-02.mp4 200`), `GET /api/media/direct/${COMPANY}/video_recording/${MASK} 200`);
});

test("the fields that carry a document's address - ours and the carrier's - are hidden whole, by name", () => {
    for (const name of ["mediaUrl", "storedMediaUrl", "originalMediaUrl", "previewUrl", "media_url", "original_media_url", "preview_url", "MEDIA_URL", "media_urls"]) assert.equal(isSecretKey(name), true, name);
    const carrier = "https://s3.amazonaws.com/faxes-prod/9f8e/in.pdf";
    const out = redactLogText(`Request: POST h/api/fax/webhook/inbound - Body: {"data":{"payload":{"fax_id":"f-1","media_url":"${carrier}?X-Amz-Signature=abcdef0123","original_media_url":"${carrier}","preview_url":"https://s3.amazonaws.com/faxes-prod/9f8e/p.png","page_count":2}}}`);
    assert.equal(out, `Request: POST h/api/fax/webhook/inbound - Body: {"data":{"payload":{"fax_id":"f-1","media_url":"${MASK}","original_media_url":"${MASK}","preview_url":"${MASK}","page_count":2}}}`);
    assert.equal(redactLogText(`{"rows":[{"faxId":"f-1","storedMediaUrl":"${DOCUMENT}","mediaUrl":"${DOCUMENT}","previewUrl":null,"pageCount":2}]}`).includes(FILE), false);
    /* escaped inside another string, as an internal call's answer is logged */
    const nested = redactLogText(JSON.stringify({ data: JSON.stringify({ storedMediaUrl: DOCUMENT, originalMediaUrl: carrier }) }));
    assert.equal(nested.includes(FILE) || nested.includes("faxes-prod"), false, nested);
    /* in an address */
    assert.equal(redactLogText("GET /x?media_url=https%3A%2F%2Fh%2Fa.pdf&page=1 200"), `GET /x?media_url=${MASK}&page=1 200`);
});

test("NEGATIVE CONTROL: what is not a document served without sign-in is left to be read", () => {
    /* a recording, a greeting: fetched with a session, or by the switch with its secret - the name alone opens nothing */
    for (const plain of [
        `GET /api/media/${COMPANY}/recording/call-1.mp3 200`,
        `GET /api/media/direct/${COMPANY}/recording/call-1.mp3 401`,
        `GET /api/media/direct/${COMPANY}/greeting/welcome.wav 200`,
        "POST /api/media/direct/upload/url 200",
        "POST /api/media/upload/url 200",
        '{"media":"email","url":"https://example.com/help","fileName":"contract.pdf","file_name":"contract.pdf"}',
        `/api/media/direct/${COMPANY}/fax/`,
    ]) assert.equal(redactLogText(plain), plain);
    for (const name of ["media", "url", "fileName", "file_name", "preview", "mediaType", "social_media"]) assert.equal(isSecretKey(name), false, name);
});

/* --- it must never break the request it is logging --------------------------- */

test("anything that is not text is logged as text, and nothing throws", () => {
    assert.equal(redactLogText(undefined), "undefined");
    assert.equal(redactLogText(12345), "12345");
    assert.equal(redactLogText(""), "");
    assert.equal(isSecretKey({ toString() { throw new Error("no"); } }), true, "a name that cannot be read is treated as secret");
});

test("an entry that cannot be checked is withheld, not written as it is", () => {
    const hostile = { toString() { throw new Error("no"); } };
    assert.equal(redactLogText(hostile), redaction.WITHHELD);
    assert.match(redaction.WITHHELD, /withheld/);
});

test("a large body is handled in a time that does not grow out of hand", () => {
    const row = '{"uuid":"c0000000-0000-4000-8000-000000000001","did_number":"+12125550100","note":"4242 4242 4242 4241 and 1234567890123456","token":"abc"},';
    const big = `Response: 200 - Body: {"rows":[${row.repeat(20000)}{}]}`;
    const started = Date.now();
    const out = redactLogText(big);
    assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms for ${big.length} bytes`);
    assert.equal(out.includes('"token":"abc"'), false);
    assert.equal(out.length, big.length + 20000 * 2);
});
