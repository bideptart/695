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
    /* (the stored document's own name - <uuid>.pdf - is hidden as well: with the company's id it is the document's address once it is uploaded) */
    assert.ok(out.includes(`https://s3.example.com/bucket/c-1/fax/${MASK}.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=${MASK}&X-Amz-Date=20261002T070000Z&X-Amz-Expires=3600&X-Amz-Security-Token=${MASK}&X-Amz-Signature=${MASK}&X-Amz-SignedHeaders=host"`), out);
    assert.ok(out.includes(`"file_name":"${MASK}.pdf"`), out);
    assert.ok(out.startsWith('Response: 200 - Body: {"success":true,"data":{"result":{"url":"https://s3.example.com/bucket/c-1/fax/'), "the rest of the line is as it was");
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

/* --- the gaps the first hour of the logs showed (2 October 2026) ------------------ */

test("NEGATIVE CONTROL: a document's address is hidden in the forms the platform uses inside itself - an internal call's `endpoint`, and the media service's own address", () => {
    const VIDEO = "room-7731_1790000000-442.mp4";
    const lines = [
        /* errors-<date>.log and combined-<date>.log: the endpoint an internal call names when it fails */
        `{"endpoint":"direct/${COMPANY}/fax/${FILE}","error":"AxiosError: Request failed with status code 404","level":"error","message":"Media server call failed: Request failed with status code 404"}`,
        `{"endpoint":"direct/${COMPANY}/video_recording/${VIDEO}","error":"x","level":"error"}`,
        /* combined-<date>.log: the address the call was made to */
        `{"level":"info","message":"Media server call successful: http://localhost:3005/api/v1/direct/${COMPANY}/fax/${FILE}","responseStatus":200}`,
        `{"level":"info","message":"Media server call successful: http://localhost:3005/api/v1/direct/${COMPANY}/video_recording/${VIDEO}","responseStatus":200}`,
        /* a line of plain text, as a service writes it to pm2's log */
        `Media server call failed endpoint: direct/${COMPANY}/fax/${FILE} status 404`,
        `endpoint=direct/${COMPANY}/video_recording/${VIDEO}`,
        /* carried inside another address, and escaped inside another string */
        `GET /x?next=${encodeURIComponent(`http://localhost:3005/api/v1/direct/${COMPANY}/fax/${FILE}`)}&y=1 200`,
        `GET /x?endpoint=${encodeURIComponent(`direct/${COMPANY}/video_recording/${VIDEO}`)} 200`,
        JSON.stringify({ data: JSON.stringify({ endpoint: `direct/${COMPANY}/fax/${FILE}` }) }),
        /* at the very start of a line */
        `direct/${COMPANY}/fax/${FILE}`,
    ];
    for (const line of lines) {
        const out = redactLogText(line);
        assert.equal(out.includes(FILE) || out.includes(VIDEO), false, out);
        assert.equal(out.includes("21281509") || out.includes("7731"), false, out);
        assert.ok(out.includes(COMPANY), "whose document it was stays readable");
        assert.equal(redactLogText(out), out, "running it twice changes nothing more");
    }
    assert.equal(redactLogText(`{"endpoint":"direct/${COMPANY}/fax/${FILE}","error":"x"}`), `{"endpoint":"direct/${COMPANY}/fax/${MASK}","error":"x"}`);
    assert.equal(redactLogText(`call: http://localhost:3005/api/v1/direct/${COMPANY}/video_recording/${VIDEO} ok`), `call: http://localhost:3005/api/v1/direct/${COMPANY}/video_recording/${MASK} ok`);
    /* the public form is hidden as it was */
    assert.equal(redactLogText(`GET /api/media/direct/${COMPANY}/fax/${FILE} 200`), `GET /api/media/direct/${COMPANY}/fax/${MASK} 200`);
    /* a name too short to be learned and hidden wherever else it stands is still hidden in its address - plain and encoded */
    assert.equal(redactLogText(`{"endpoint":"direct/${COMPANY}/fax/a.pdf"}`), `{"endpoint":"direct/${COMPANY}/fax/${MASK}"}`);
    assert.equal(redactLogText(`GET /x?endpoint=direct%2F${COMPANY}%2Ffax%2Fa.pdf&y=1 200`), `GET /x?endpoint=direct%2F${COMPANY}%2Ffax%2F${MASK}&y=1 200`);
    assert.equal(redactLogText(`GET /x?next=http%3A%2F%2Flocalhost%3A3005%2Fapi%2Fv1%2Fdirect%2F${COMPANY}%2Fvideo_recording%2Fr.mp4 200`), `GET /x?next=http%3A%2F%2Flocalhost%3A3005%2Fapi%2Fv1%2Fdirect%2F${COMPANY}%2Fvideo_recording%2F${MASK} 200`);
    /* NOT a document's address: `direct` inside another word, another kind of file, a path with no file */
    for (const plain of [
        "GET /redirect/acme/fax/contract-of-sale.pdf 200",
        "GET /api/indirect/acme/fax/contract-of-sale.pdf 200",
        `{"endpoint":"direct/${COMPANY}/recording/call-1.mp3"}`,
        `{"endpoint":"direct/${COMPANY}/greeting/welcome.wav"}`,
        `{"endpoint":"direct/upload/url"}`,
        `{"endpoint":"direct/${COMPANY}/fax/"}`,
        `{"endpoint":"fax/send","note":"sent direct"}`,
    ]) assert.equal(redactLogText(plain), plain);
});

test("NEGATIVE CONTROL: a document's file name is hidden wherever else the same entry carries it, and a stored fax's name is hidden on its own", () => {
    const VIDEO = "room-7731_1790000000-442.mp4";
    /* beside its address: the name is learned from the address */
    const saved = redactLogText(`Request: POST h/api/v1/webhook/meeting/save-recording - Body: {"meetingId":"m-1","fileName":"${VIDEO}","url":"https://h/api/media/direct/${COMPANY}/video_recording/${VIDEO}"}\nResponse: 200 - Body: {"data":{"name":"${VIDEO}","size":10}}`);
    assert.equal(saved.includes(VIDEO) || saved.includes("7731"), false, saved);
    assert.ok(saved.includes(`"fileName":"${MASK}"`) && saved.includes(`"name":"${MASK}"`) && saved.includes('"meetingId":"m-1"'), saved);
    assert.equal(redactLogText(saved), saved);
    /* a stored fax is <uuid>.pdf: hidden whatever field it is in, with no address beside it - the logger has already hidden `mediaUrl` by its name */
    assert.equal(redactLogText(`Request: POST h/api/fax/send - Body: {"from":"+12125550100","to":"+12125550101","mediaUrl":"${MASK}","pageCount":1,"fileName":"${FILE}"}`),
        `Request: POST h/api/fax/send - Body: {"from":"+12125550100","to":"+12125550101","mediaUrl":"${MASK}","pageCount":1,"fileName":"${MASK}.pdf"}`);
    assert.equal(redactLogText(`{"stored":"21281509-AAAA-4BBB-8CCC-0123456789AB.TIFF","other":"21281509-aaaa-4bbb-8ccc-0123456789ab.tif"}`), `{"stored":"${MASK}.TIFF","other":"${MASK}.tif"}`);
    /* NOT hidden: an id on its own, another kind of file named by an id, an ordinary file name, a short name that could be any word */
    for (const plain of [
        '{"uuid":"21281509-aaaa-4bbb-8ccc-0123456789ab","company_uuid":"c0000000-0000-4000-8000-000000000001"}',
        '{"avatar":"21281509-aaaa-4bbb-8ccc-0123456789ab.png","export":"21281509-aaaa-4bbb-8ccc-0123456789ab.pdfx"}',
        '{"fileName":"contract.pdf","file_name":"Invoice 2026-10.pdf"}',
    ]) assert.equal(redactLogText(plain), plain);
    const short = redactLogText(`{"link":"/api/media/direct/${COMPANY}/fax/a.pdf","note":"see a.pdf and data.pdf"}`);
    assert.equal(short, `{"link":"/api/media/direct/${COMPANY}/fax/${MASK}","note":"see a.pdf and data.pdf"}`);
    for (const name of ["fileName", "file_name", "name"]) assert.equal(isSecretKey(name), false, name);
});

test("NEGATIVE CONTROL: what a sign-in with Google posts - `credential`, the person's ID token - is hidden by its name, and a signed token is hidden under any name", () => {
    /* made up for this file: three runs of base64url, the shape of a signed token */
    const token = ["eyJhbGciOiJSUzI1NiIsImtpZCI6Im1hZGUtdXAifQ", "eyJlbWFpbCI6ImFkYUBleGFtcGxlLmNvbSIsIm5hbWUiOiJBZGEifQ", "c2lnbmF0dXJlLW1hZGUtdXAtZm9yLXRoaXMtZmlsZQ"].join(".");
    for (const name of ["credential", "Credential", "credentials", "googleCredential", "google_credential", "id_token", "idToken"]) assert.equal(isSecretKey(name), true, name);
    for (const name of ["accredited", "incredible", "credit", "credited_at", "credentialing"]) assert.equal(isSecretKey(name), false, name);
    const posted = redactLogText(`Request: POST IP: 203.0.113.9 URL: h/api/auth/google - Body: {"credential":"${token}","device_id":"d-1"}`);
    assert.equal(posted, `Request: POST IP: 203.0.113.9 URL: h/api/auth/google - Body: {"credential":"${MASK}","device_id":"d-1"}`);
    /* a body that could not be parsed, an address line, escaped text */
    assert.equal(redactLogText(`credential=${token}&g_csrf_token=abc123`), `credential=${MASK}&g_csrf_token=${MASK}`);
    assert.equal(redactLogText(`GET /cb?credential=${token}&state=1 200`), `GET /cb?credential=${MASK}&state=1 200`);
    assert.equal(redactLogText(JSON.stringify({ data: JSON.stringify({ credential: token }) })).includes("eyJ"), false);
    /* under a name nothing would guess, and in plain text: the value says what it is */
    for (const line of [`{"blob":"${token}"}`, `signed in with ${token} at noon`, `{"data":{"session":{"value":"${token}"}}}`]) {
        const out = redactLogText(line);
        assert.equal(out.includes("eyJ"), false, out);
        assert.equal(redactLogText(out), out);
    }
    assert.equal(redactLogText(`{"blob":"${token}"}`), `{"blob":"${MASK}"}`);
    /* NOT a signed token: text that merely begins the same way, or has fewer parts */
    for (const plain of ['{"note":"eyJ is how base64 of a JSON object begins"}', '{"half":"eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9"}', '{"v":"1.2.3"}']) assert.equal(redactLogText(plain), plain);
});

test("the line written when the support sign-in code is used keeps who it was traceable and not their address", () => {
    assert.equal(redaction.maskEmail("ada.lovelace@example.com"), `a${MASK}@example.com`);
    assert.equal(redaction.maskEmail("a@b.co"), `a${MASK}@b.co`);
    assert.equal(redaction.maskEmail(`a${MASK}@example.com`), `a${MASK}@example.com`, "already masked: left as it is");
    for (const other of ["", "not-an-address", "@example.com", "ada@", "two words@example.com", null, undefined, 12]) assert.equal(redaction.maskEmail(other), String(other === null || other === undefined ? "" : other));
    assert.equal(redaction.maskEmail({ toString() { throw new Error("no"); } }), MASK);
    /* the two lines as pm2's log holds them - what the scrub is given */
    const used = "2026-10-02T15:17:02: [MASTER_OTP] bypass used email=ada.lovelace@example.com device=7f3c2a10-0000-4000-8000-00000000d001 ip=203.0.113.9 env=production";
    assert.equal(redactLogText(used), `2026-10-02T15:17:02: [MASTER_OTP] bypass used email=a${MASK}@example.com device=7f3c2a10-0000-4000-8000-00000000d001 ip=203.0.113.9 env=production`);
    assert.equal(redactLogText("[MASTER_OTP] settings changed by=ops@example.com ip=203.0.113.9 enabled=true ips=2"), `[MASTER_OTP] settings changed by=o${MASK}@example.com ip=203.0.113.9 enabled=true ips=2`);
    assert.equal(redactLogText(redactLogText(used)), redactLogText(used));
    /* the other lines of the sign-in and of the administrators' settings that name a person */
    assert.equal(redactLogText("[MFA_REQUIRED] trusted-device skip refused email=ada.lovelace@example.com device=d-1"), `[MFA_REQUIRED] trusted-device skip refused email=a${MASK}@example.com device=d-1`);
    assert.equal(redactLogText("[TRUSTED_DEVICE] otp skipped email=ada.lovelace@example.com device=d-1 verified_at=Fri Oct 02 2026 days=30"), `[TRUSTED_DEVICE] otp skipped email=a${MASK}@example.com device=d-1 verified_at=Fri Oct 02 2026 days=30`);
    assert.equal(redactLogText("[ADMIN_ACCESS] allowlist saved by=ops@example.com ip=203.0.113.9 count=2"), `[ADMIN_ACCESS] allowlist saved by=o${MASK}@example.com ip=203.0.113.9 count=2`);
    /* NEGATIVE CONTROL: no other line's addresses are touched - a request log is full of them, and that is another question */
    for (const plain of ['{"email":"ada.lovelace@example.com"}', "sign-in email=ada.lovelace@example.com ok", "[OTHER_TAG] something email=ada.lovelace@example.com", "MASTER_OTP bypass used email=ada.lovelace@example.com",
        "[MASTER_OTP] rejected: correct code, ip not allowed ip=203.0.113.9 allowlist_size=2 production=true"]) assert.equal(redactLogText(plain), plain);
});

/* --- what an internal call's answer is, in the service log ---------------------- */

const ROWS = Array.from({ length: 500 }, (_, i) => ({ uuid: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, email: `person${i}@example.com`, first_name: "Ada", phone: `+1212555${String(i).padStart(4, "0")}` }));
const ANSWER = { success: true, data: { message: "Contacts", result: { rows: ROWS, count: 500, page: 1, limit: 500 } } };
const entry = (extra = {}) => Object.assign({ level: "info", message: "Contact API call successful: http://localhost:3004/api/v1/contact/list", responseStatus: 200, responseData: ANSWER, timestamp: "2026-10-02T15:00:00.000Z" }, extra);

test("a telephone number is written as its last four digits, and whoever a line names - by address or number, one or several - each in its own way", () => {
    const { maskPhone, maskContact, maskEmail } = redaction;
    for (const [value, wanted] of [["+12125550100", "*****0100"], ["12125550100", "*****0100"], ["(212) 555-0100", "*****0100"], ["+44 20 7946 0958", "*****0958"], [12125550100, "*****0100"],
        /* not a number worth hiding: a short code, a word, nothing */
        ["88811", "88811"], ["unknown", "unknown"], ["", ""], [null, ""], [undefined, ""], ["ext 1001", "ext 1001"],
        /* already written that way */
        ["*****0100", "*****0100"]]) assert.equal(maskPhone(value), wanted, JSON.stringify(value));
    for (const [value, wanted] of [["+12125550100", "*****0100"], ["ada.lovelace@example.com", "a*****@example.com"], ["(212) 555-0100", "*****0100"],
        ["ada@example.com,grace.hopper@example.org", "a*****@example.com,g*****@example.org"], ["+1 212 555 0100; ada@example.com", "*****0100; a*****@example.com"],
        ["to ada@example.com now", "to a*****@example.com now"], ["unknown", "unknown"], ["no", "no"], ["", ""], [null, ""], ["u-9", "u-9"],
        ["a*****@example.com", "a*****@example.com"], ["*****0100", "*****0100"]]) {
        assert.equal(maskContact(value), wanted, JSON.stringify(value));
        assert.equal(maskContact(maskContact(value)), wanted, "twice is once");
    }
    assert.equal(maskEmail("ada.lovelace@example.com"), "a*****@example.com");
    /* never throws: what cannot be read is a fixed mask - and so is anything that is not a text or a number (it is not made into text at all) */
    const unreadable = { toString() { throw new Error("no"); } };
    for (const value of [unreadable, {}, { email: "ada@example.com" }, [], ["ada@example.com"], Array(100000).fill("+12125550100"), () => "ada@example.com", Symbol("x")]) {
        assert.deepEqual([maskPhone(value), maskContact(value), maskEmail(value)], [MASK, MASK, MASK]);
    }
    /* NO MORE THAN A CONTACT'S LENGTH IS LOOKED AT: a longer text is a fixed mask and its length, and nothing of it */
    assert.equal(redaction.CONTACT_MAX, 256);
    const longest = `${"a".repeat(244)}@example.com`;
    assert.equal(longest.length, 256);
    assert.equal(maskEmail(longest), `a${MASK}@example.com`);
    assert.equal(maskContact(longest), `a${MASK}@example.com`);
    for (const long of [`a${longest}`, `${" ".repeat(300)}`, `+12125550100${" ".repeat(245)}`, `ada@example.com,${" ".repeat(20000)},+12125550100`]) {
        for (const mask of [maskEmail, maskPhone, maskContact]) {
            assert.equal(mask(long), `${MASK}(${long.length} chars)`);
            assert.equal(mask(mask(long)), `${MASK}(${long.length} chars)`, "twice is once");
        }
    }
    /* the spaces around a part of a list stay as they were */
    assert.equal(maskContact("  ada@example.com ,\t+12125550100 ; "), "  a*****@example.com ,\t*****0100 ; ");
    /* and on a tagged line an address longer than that is its length */
    assert.equal(redactLogText(`[MASTER_OTP] bypass used email=${"a".repeat(300)}@example.com device=d`), `[MASTER_OTP] bypass used email=${MASK}(312 chars) device=d`);
});

test("NEGATIVE CONTROL: the body of a list answer is never written to the service log - a list is written as its length", () => {
    const info = entry();
    const whole = JSON.stringify(info);
    const line = redaction.serviceLogLine(info, whole, undefined);
    assert.ok(whole.length > 60000 && whole.includes("person499@example.com"), "what the logger made holds every row");
    assert.equal(line, '{"level":"info","message":"Contact API call successful: http://localhost:3004/api/v1/contact/list","responseStatus":200,"responseData":{"success":true,"data":{"message":"Contacts","result":{"rows":"[list of 500]","count":500,"page":1,"limit":500}}},"timestamp":"2026-10-02T15:00:00.000Z"}');
    assert.equal(/person\d+@example\.com|\+1212555/.test(line), false, "not one row, not one address, not one number");
    assert.deepEqual(JSON.parse(line).responseData.data.result, { rows: "[list of 500]", count: 500, page: 1, limit: 500 }, "it is still a line of JSON, and says what came");
    /* the answer the caller goes on to use is not touched */
    assert.equal(info.responseData, ANSWER);
    assert.equal(ANSWER.data.result.rows.length, 500);
    assert.equal(ANSWER.data.result.rows[499].email, "person499@example.com");
    /* an answer that IS a list, lists inside lists, an empty list */
    assert.equal(redaction.answerForLog(ROWS), "[list of 500]");
    assert.deepEqual(redaction.answerForLog({ a: [[1], [2]], b: [], c: { d: [ROWS[0]] } }), { a: "[list of 2]", b: "[list of 0]", c: { d: "[list of 1]" } });
});

test("an answer keeps what it says about itself: its own fields to a depth and a width, text cut where it is long", () => {
    assert.deepEqual(redaction.ANSWER_LIMITS, { text: 300, depth: 4, fields: 40, lineText: 8000 });
    assert.deepEqual(redaction.answerForLog({ success: false, error: { message: "Limit must be a whole number", code: 422 }, ok: null, n: 0, t: true }),
        { success: false, error: { message: "Limit must be a whole number", code: 422 }, ok: null, n: 0, t: true });
    /* depth: below the fourth level an object is how many fields it had */
    assert.deepEqual(redaction.answerForLog({ a: { b: { c: { d: { e: 1, f: 2 } } } } }), { a: { b: { c: { d: "[object with 2 fields]" } } } });
    /* width: an object used as a list - keyed by id - is cut too */
    const keyed = Object.fromEntries(ROWS.slice(0, 100).map((row) => [row.uuid, row.email]));
    const cut = redaction.answerForLog(keyed);
    assert.equal(Object.keys(cut).length, 41);
    assert.equal(cut["..."], "[60 more fields]");
    /* text */
    assert.equal(redaction.answerForLog("x".repeat(300)), "x".repeat(300));
    assert.equal(redaction.answerForLog("x".repeat(301)), `${"x".repeat(300)}...[cut: 301 characters in all]`);
    /* a number, true, null, short text: the very same value, so a caller can tell nothing was cut */
    for (const same of [0, 17, -1.5, true, false, null, undefined, "", "ok"]) assert.equal(redaction.answerForLog(same), same);
    /* what is not data */
    assert.equal(redaction.answerForLog(Buffer.alloc(2048)), "[2048 bytes]");
    assert.equal(redaction.answerForLog({ pipe() {}, on() {} }), "[stream]");
    assert.equal(redaction.answerForLog(new Date("2026-10-02T15:00:00Z")), "2026-10-02T15:00:00.000Z");
    assert.equal(redaction.answerForLog(10n), "10");
    assert.equal(redaction.answerForLog(new Error("boom")), "boom");
    assert.deepEqual(redaction.answerForLog({ f() {}, s: Symbol("x"), kept: 1 }), { kept: 1 });
    /* something that goes round, or cannot be read: an answer comes back, and nothing throws */
    const round = { name: "a" }; round.self = round;
    assert.deepEqual(redaction.answerForLog(round), { name: "a", self: { name: "a", self: { name: "a", self: { name: "a", self: "[object with 2 fields]" } } } });
    assert.equal(redaction.answerForLog(new Proxy({}, { ownKeys() { throw new Error("no"); } })), "[withheld: it could not be read for the log]");
});

test("a line with nothing to summarise is the line the logger made, untouched - an error's message and its stack are kept", () => {
    const stack = `Error: Request failed with status code 404\n${"    at somewhere (file.js:1:1)\n".repeat(40)}`;
    const info = { level: "error", message: "Media server call failed: Request failed with status code 404", error: stack, endpoint: "fax/list", timestamp: "2026-10-02T15:00:00.000Z" };
    assert.ok(stack.length > 1000 && stack.length < 8000);
    assert.equal(redaction.serviceLogLine(info, "THE LINE AS MADE", undefined), "THE LINE AS MADE");
    assert.equal(redaction.serviceLogLine({ level: "warn", message: "Contact API circuit opened", breaker: "contact" }, "L", undefined), "L");
    /* text longer than any message or stack is cut, and says so */
    const long = redaction.serviceLogLine({ level: "error", message: "x", error: "e".repeat(9000) }, "L", undefined);
    assert.deepEqual(JSON.parse(long), { level: "error", message: "x", error: `${"e".repeat(8000)}...[cut: 9000 characters in all]` });
    /* an entry that is not an object, and one that cannot be read: nothing throws, and no body is written */
    for (const odd of [null, undefined, "text", 7]) assert.equal(redaction.serviceLogLine(odd, "L", undefined), "L");
    const hostile = new Proxy({ level: "info", message: "m" }, { ownKeys() { throw new Error("no"); } });
    assert.equal(redaction.serviceLogLine(hostile, whole(), undefined), '{"level":"info","message":"m","note":"[the entry\'s other fields are withheld: they could not be summarised]"}');
    function whole() { return JSON.stringify(entry()); }
});

test("NEGATIVE CONTROL: only SERVICE_LOG_BODIES=full writes whole answers again - and nothing else does", () => {
    for (const on of ["full", "FULL", " Full "]) assert.equal(redaction.serviceLogBodies(on), "full", on);
    for (const off of [undefined, null, "", "summary", "true", "1", "yes", "all", "ful", "full!"]) assert.equal(redaction.serviceLogBodies(off), "summary", String(off));
    const info = entry();
    const whole = JSON.stringify(info);
    assert.equal(redaction.serviceLogLine(info, whole, "full"), whole);
    for (const off of [undefined, "", "summary", "true", "ful"]) assert.equal(redaction.serviceLogLine(info, whole, off).includes("person"), false, String(off));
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

test("NEGATIVE CONTROL: a document's address is hidden with no `direct/` before it - by the company's id, the kind of document, the file", () => {
    const VIDEO = "room-7731_1790000000-442.webm";
    const ID = COMPANY;
    for (const [line, wanted] of [
        /* the address a recording is asked for at, in the access log */
        [`GET /api/media/${ID}/video_recording/${VIDEO} 200 3.1 ms 48213`, `GET /api/media/${ID}/video_recording/${MASK} 200 3.1 ms 48213`],
        /* where it is kept, in an answer */
        [`{"url":"https://store.example.invalid/bucket/${ID}/video_recording/${VIDEO}","size":1}`, `{"url":"https://store.example.invalid/bucket/${ID}/video_recording/${MASK}","size":1}`],
        [`{"key":"${ID}/fax/${FILE}"}`, `{"key":"${ID}/fax/${MASK}"}`],
        /* carried inside another address */
        [`GET /x?next=%2Fapi%2Fmedia%2F${ID}%2Fvideo_recording%2F${VIDEO}&y=1 200`, `GET /x?next=%2Fapi%2Fmedia%2F${ID}%2Fvideo_recording%2F${MASK}&y=1 200`],
        /* a short name, and capitals */
        [`${ID.toUpperCase()}/FAX/a.pdf`, `${ID.toUpperCase()}/FAX/${MASK}`],
        /* a name too short to be learned, in the encoded form: hidden by the rule for that form alone */
        [`{"next":"x%2F${ID}%2Fvideo_recording%2Fr.mp4&y=1","key":"${ID}%2Ffax%2Fa.pdf"}`, `{"next":"x%2F${ID}%2Fvideo_recording%2F${MASK}&y=1","key":"${ID}%2Ffax%2F${MASK}"}`],
        /* whatever stands before the id */
        [`GET /redirect/${ID}/fax/contract-of-sale.pdf 200`, `GET /redirect/${ID}/fax/${MASK} 200`],
    ]) {
        assert.equal(redactLogText(line), wanted);
        assert.equal(redactLogText(wanted), wanted, "running it twice changes nothing more");
    }
    /* the name is learned from such an address too, and hidden wherever else the entry has it */
    const entry = redactLogText(`Request: POST h/api/v1/webhook/meeting/save-recording - Body: {"fileName":"${VIDEO}","name":"${VIDEO}","path":"/api/media/${ID}/video_recording/${VIDEO}"}`);
    assert.equal(entry.includes("7731"), false, entry);
    assert.ok(entry.includes(`"fileName":"${MASK}","name":"${MASK}"`), entry);
    /* NOT such an address: no id before it, another kind of document, no file */
    for (const plain of [
        "GET /api/media/acme/video_recording/room-1.webm 200",
        `GET /api/media/${ID}/recording/call-1.mp3 200`,
        `GET /api/media/${ID}/greeting/welcome.wav 200`,
        `{"path":"${ID}/video_recording/"}`,
        `{"company":"${ID}","kind":"video_recording","count":3}`,
        "c0000000-0000-4000-8000-00000000000/fax/one-digit-short.pdf",
    ]) assert.equal(redactLogText(plain), plain);
});

test("a name is secret in text exactly when isSecretKey says so: a word of the name, never a part of another word", () => {
    /* thousands of made names: each word, written every way, with everything that can stand before and after it */
    const before = ["", "a", "z", "A", "Z", "1", "_", "-", ".", "x_", "email_", "verify", "VERIFY", "aB", "AB", "A1", "é", "my.", "user[", "%5B"];
    const after = ["", "s", "S", "x", "X", "1", "_", "_code", "Code", "CODE", "C", "Cd", "CDe", "-x", ".x", "]", "é", "s_at"];
    const cased = (word) => {
        const all = new Set([word, word.toUpperCase(), word[0].toUpperCase() + word.slice(1)]);
        /* every way of writing the three letters of "otp"; for the long words, a capital in each place */
        if (word.length <= 4) for (let mask = 0; mask < 2 ** word.length; mask += 1) all.add([...word].map((letter, i) => ((mask >> i) & 1 ? letter.toUpperCase() : letter)).join(""));
        else for (let i = 0; i < word.length; i += 1) all.add(word.slice(0, i) + word[i].toUpperCase() + word.slice(i + 1));
        return [...all];
    };
    let made = 0, secret = 0;
    for (const word of ["otp", "totp", "credential", "credentials", "hotplug", "footprint", "slot"]) {
        for (const written of cased(word)) {
            for (const lead of before) {
                for (const tail of after) {
                    const name = `${lead}${written}${tail}`;
                    const wanted = isSecretKey(name);
                    made += 1; if (wanted) secret += 1;
                    assert.equal(redactLogText(`{"a":1,"${name}":"v-1","b":2}`), wanted ? `{"a":1,"${name}":"${MASK}","b":2}` : `{"a":1,"${name}":"v-1","b":2}`, `JSON: ${name}`);
                    assert.equal(redactLogText(`{"${name}": 7}`), wanted ? `{"${name}": "${MASK}"}` : `{"${name}": 7}`, `JSON, a number: ${name}`);
                    if (/^[A-Za-z0-9_.-]+$/.test(name)) assert.equal(redactLogText(`{\\"${name}\\":\\"v-1\\"}`), wanted ? `{\\"${name}\\":\\"${MASK}\\"}` : `{\\"${name}\\":\\"v-1\\"}`, `escaped JSON: ${name}`);
                    if (/^[A-Za-z0-9_.%[\]-]+$/.test(name)) assert.equal(redactLogText(`GET /x?a=1&${name}=v-1&b=2 200`), wanted ? `GET /x?a=1&${name}=${MASK}&b=2 200` : `GET /x?a=1&${name}=v-1&b=2 200`, `address: ${name}`);
                }
            }
        }
    }
    assert.ok(made > 10000 && secret > 500 && secret < made / 2, `${made} names, ${secret} of them secret`);
    /* a fragment is found anywhere in a name, whatever the letters' case - as isSecretKey finds it */
    for (const name of ["password", "PASSWORD", "newPassword", "x_password_y", "apiKey", "APIKEY", "api_key", "api-key", "Api.Key", "cardNumber", "CARD_NUMBER", "telnyxDetails", "mediaUrl", "previewUrl", "securityCode", "id_token", "idToken"]) {
        assert.equal(isSecretKey(name), true, name);
        assert.equal(redactLogText(`{"${name}":"v-1"}`), `{"${name}":"${MASK}"}`, name);
        assert.equal(redactLogText(`?${name}=v-1&z=1`), `?${name}=${MASK}&z=1`, name);
    }
});

test("NEGATIVE CONTROL: a text longer than the ceiling is not searched at all - it is written as its length, and nothing of it", () => {
    assert.equal(redaction.SCAN_MAX, 256 * 1024);
    const secret = '"password":"hunter2-made-up"';
    const within = `{${secret},"pad":"${"x".repeat(redaction.SCAN_MAX - secret.length - 11)}"}`;
    assert.equal(within.length, redaction.SCAN_MAX);
    assert.ok(redactLogText(within).startsWith(`{"password":"${MASK}","pad":"xxx`), "at the ceiling an entry is searched as ever");
    const over = `${within} `;
    assert.equal(redactLogText(over), `[withheld: ${over.length} bytes, too long to scan]`);
    /* an entry of the request log begins and ends with a line end, and a line of a file ends with one: they are kept */
    assert.equal(redactLogText(`\n${over}\n`), `\n[withheld: ${over.length + 2} bytes, too long to scan]\n`);
    assert.equal(redactLogText(`${over}\n`), `[withheld: ${over.length + 1} bytes, too long to scan]\n`);
    /* its length in bytes, as the file would have had it */
    assert.equal(redactLogText("é".repeat(redaction.SCAN_MAX + 1)), `[withheld: ${2 * (redaction.SCAN_MAX + 1)} bytes, too long to scan]`);
    /* what is written is itself an entry that is left as it is */
    assert.equal(redactLogText(redactLogText(over)), redactLogText(over));
    /* WHICH REQUEST IT WAS is kept - the time, the method, the address without its query, the status - and nothing of either body */
    const pad = "x".repeat(redaction.SCAN_MAX);
    const stamp = "[2026-10-02T10:00:00.000Z]";
    const entry = (address, status = 422) => `\n${stamp} Request: POST IP: 203.0.113.5 URL: ${address} - Body: {"note":"${pad}","password":"hunter2-made-up"}\n[2026-10-02T10:00:00.120Z] Response: ${status} - Body: {"success":false,"token":"tokMADEUP"}\n`;
    const kept = (text) => redactLogText(text).replace(/\[withheld: \d+ bytes, too long to scan\]/, "[withheld]");
    assert.equal(kept(entry("api.example.invalid/api/user/list?token=abc&page=2")), "\n[withheld] 2026-10-02T10:00:00.000Z POST api.example.invalid/api/user/list -> 422\n");
    /* the address goes through the rules: a document's is hidden as anywhere */
    assert.equal(kept(entry(`api.example.invalid/api/media/direct/${COMPANY}/fax/${FILE}`, 200)), `\n[withheld] 2026-10-02T10:00:00.000Z POST api.example.invalid/api/media/direct/${COMPANY}/fax/${MASK} -> 200\n`);
    for (const text of [entry("h/api/x"), entry("h/api/x?password=hunter2-made-up")]) for (const secret of ["hunter2", "tokMADEUP", "xxxx", "203.0.113.5"]) assert.equal(redactLogText(text).includes(secret), false, secret);
    assert.equal(redactLogText(redactLogText(entry("h/api/x"))), redactLogText(entry("h/api/x")), "what is written is left as it is");
    /* the SMS service's logger writes a request's line on its own, with no status after it */
    assert.equal(kept(`${stamp} Request: POST sms.example.test/api/v1/fax/send - Body: {"n":"${pad}"}\n`), "[withheld] 2026-10-02T10:00:00.000Z POST sms.example.test/api/v1/fax/send\n");
    /* the status is the one on the line after the request's, not one a body says later */
    assert.equal(kept(`\n${stamp} Request: GET IP: ::1 URL: h/api/x - Body: {}\n[2026-10-02T10:00:00.120Z] Response: 200 - Body: ${pad}\n[2026-10-02T10:00:01.000Z] Response: 999 - Body: made up\n`), "\n[withheld] 2026-10-02T10:00:00.000Z GET h/api/x -> 200\n");
    /* NOT kept: anything of an entry that does not begin as the logger begins one - a head with a space in its address, no address, an address too long to be one, a line of a service log */
    for (const text of [`\n${stamp} Request: POST IP: 1.2.3.4 URL: h/api/x y - Body: ${pad}\n`, `\n${stamp} Request: POST IP: ${pad} URL: h/x - Body: {}\n`, `\n${stamp} Request: POST IP: 1.2.3.4 URL: h/${pad} - Body: {}\n`,
        `\n${stamp} request: POST IP: 1.2.3.4 URL: h/x - Body: ${pad}\n`, `{"level":"info","message":"Request: POST IP: x URL: h/x - Body: ${pad}"}\n`, ` ${stamp} Request: POST IP: 1.2.3.4 URL: h/x - Body: ${pad}`]) {
        assert.ok(/^\n?\[withheld: \d+ bytes, too long to scan\]\n?$/.test(redactLogText(text)), text.slice(0, 70));
    }
    /* a file already on disk is another matter: nobody's request waits, and its long lines are searched and kept */
    const stored = redaction.redactStoredLogText(over);
    assert.equal(stored.length, over.length - "hunter2-made-up".length + MASK.length);
    assert.equal(stored.includes("hunter2"), false);
    assert.equal(redaction.redactStoredLogText("{\"otp\":\"771904\"}"), redactLogText("{\"otp\":\"771904\"}"), "under the ceiling the two are the same");
});

test("NEGATIVE CONTROL: a text of an answer is redacted BEFORE it is cut - a long token, and a secret the cut would fall inside", () => {
    /* a signed token longer than the cut, under a name nothing would guess */
    const long = ["eyJhbGciOiJSUzI1NiIsImtpZCI6Im1hZGUtdXAifQ", `eyJ${"bWFkZS11cC1wYXlsb2Fk".repeat(40)}`, "c2lnbmF0dXJlLW1hZGUtdXAtZm9yLXRoaXMtZmlsZQ"].join(".");
    assert.ok(long.length > 600);
    const answer = redaction.answerForLog({ blob: long, note: "kept" });
    assert.deepEqual(answer, { blob: `${MASK}...[cut: ${long.length} characters in all]`, note: "kept" });
    assert.equal(JSON.stringify(answer).includes("eyJ"), false);
    /* JSON inside a text, with a password that straddles the three-hundredth character */
    for (const at of [270, 285, 295, 299, 300]) {
        const inner = `${"x".repeat(at)}{"user":"ada","password":"hunter2-made-up-and-long-enough-to-cross"}${"y".repeat(100)}`;
        const cut = redaction.answerForLog({ detail: inner }).detail;
        assert.equal(cut.includes("hunter2"), false, `the cut at ${at}: ${cut.slice(-80)}`);
        assert.ok(cut.endsWith(`...[cut: ${inner.length} characters in all]`), cut.slice(-60));
        /* and as the logger writes it: the line made, then redacted */
        const line = redactLogText(redaction.serviceLogLine({ level: "info", message: "call successful", responseData: { detail: inner } }, "(the line as the logger made it)", undefined));
        assert.equal(line.includes("hunter2"), false, line.slice(-120));
    }
    /* the same in a field of the line itself, which is cut much later */
    const stack = `${"x".repeat(7990)}?token=tokMADEUP9f8e7d6c5b4a&page=2${"y".repeat(50)}`;
    const line = redaction.serviceLogLine({ level: "error", message: stack }, "(the line)", undefined);
    assert.equal(line.includes("tokMADEUP"), false);
    /* a text within the limit is not touched here: it is redacted where it stands, in the finished line */
    assert.equal(redaction.answerForLog({ password: "short" }).password, "short");
    assert.equal(redactLogText(JSON.stringify(redaction.answerForLog({ password: "short" }))), `{"password":"${MASK}"}`);
    /* a text longer than the ceiling is its length */
    assert.equal(redaction.answerForLog("z".repeat(redaction.SCAN_MAX + 1)), `[withheld: ${redaction.SCAN_MAX + 1} bytes, too long to scan]...[cut: ${redaction.SCAN_MAX + 1} characters in all]`);
});

test("a signed token is found where a run of its characters begins - and a text of such runs is not searched twice", () => {
    const token = ["eyJhbGciOiJSUzI1NiIsImtpZCI6Im1hZGUtdXAifQ", "eyJlbWFpbCI6ImFkYUBleGFtcGxlLmNvbSJ9", "c2lnbmF0dXJlLW1hZGUtdXA"].join(".");
    for (const lead of ['"', "'", " ", "=", ":", "/", "(", "\n", ".", ","]) assert.equal(redactLogText(`x${lead}${token} y`), `x${lead}${MASK} y`, JSON.stringify(lead));
    assert.equal(redactLogText(token), MASK);
    assert.equal(redactLogText(`${token}.${token}`), `${MASK}.${MASK}`);
    /* glued to the end of another run of the same characters it is part of that run, and is left to the rules that go by names */
    assert.equal(redactLogText(`ref-${token}`), `ref-${token}`);
    assert.equal(redactLogText(`{"token":"ref-${token}"}`), `{"token":"${MASK}"}`);
});

test("a large body is handled in a time that does not grow out of hand", () => {
    const row = '{"uuid":"c0000000-0000-4000-8000-000000000001","did_number":"+12125550100","note":"4242 4242 4242 4241 and 1234567890123456","token":"abc"},';
    /* under the ceiling: searched */
    const some = `Response: 200 - Body: {"rows":[${row.repeat(1500)}{}]}`;
    assert.ok(some.length < redaction.SCAN_MAX);
    let started = Date.now();
    let out = redactLogText(some);
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms for ${some.length} bytes`);
    assert.equal(out.includes('"token":"abc"'), false);
    assert.equal(out.length, some.length + 1500 * 2);
    /* over it: not searched by the logger; searched, and kept, when it is a line of a file already on disk */
    const big = `Response: 200 - Body: {"rows":[${row.repeat(20000)}{}]}`;
    started = Date.now();
    assert.equal(redactLogText(big), `[withheld: ${big.length} bytes, too long to scan]`);
    assert.ok(Date.now() - started < 100, `took ${Date.now() - started} ms to withhold ${big.length} bytes`);
    started = Date.now();
    out = redaction.redactStoredLogText(big);
    assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms for ${big.length} bytes`);
    assert.equal(out.includes('"token":"abc"'), false);
    assert.equal(out.length, big.length + 20000 * 2);
});
