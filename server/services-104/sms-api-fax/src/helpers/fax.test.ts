/**
 * Unit tests for the fax rules. No database, no network:
 *   node --experimental-strip-types src/helpers/fax.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
    carrierPages, checkMediaUrl, digitsOf, isFinalStatus, publicApiOrigins, refundFor,
    shouldAdvance, statusFromEvent, threadIdFor, toE164,
} from "./fax.ts";

const COMPANY = "11111111-2222-3333-4444-555555555555";
const ORIGINS = ["https://api.example.test"];
const doc = (path: string) => `https://api.example.test${path}`;

test("numbers are compared on digits and stored with a plus", () => {
    assert.equal(digitsOf("+1 (212) 555-0100"), "12125550100");
    assert.equal(toE164("1 212 555 0100"), "+12125550100");
    assert.equal(toE164(""), "");
    assert.equal(toE164(null), "");
});

test("a thread id is our number then theirs, digits only", () => {
    assert.equal(threadIdFor("+12125550100", "+14155550199"), "12125550100_14155550199");
    /* The portal splits on "_" and reads the id from the address bar, where a
       "+" would come back as a space. */
    assert.equal(threadIdFor("+12125550100", "+14155550199").includes("+"), false);
    assert.equal(threadIdFor("+12125550100", "+14155550199").split("_").length, 2);
});

test("carrier events map to one word each", () => {
    assert.equal(statusFromEvent("fax.queued"), "queued");
    assert.equal(statusFromEvent("fax.media.processed"), "processing");
    assert.equal(statusFromEvent("fax.sending.started"), "sending");
    assert.equal(statusFromEvent("fax.delivered"), "delivered");
    assert.equal(statusFromEvent("fax.receiving.started"), "receiving");
    assert.equal(statusFromEvent("fax.received"), "received");
    assert.equal(statusFromEvent("fax.failed"), "failed");
    assert.equal(statusFromEvent("FAX.DELIVERED"), "delivered");
});

test("an event that says nothing about progress has no status", () => {
    assert.equal(statusFromEvent("fax.email.delivered"), null);
    assert.equal(statusFromEvent(""), null);
    assert.equal(statusFromEvent(undefined), null);
});

test("a fax moves forward", () => {
    assert.equal(shouldAdvance(null, "queued"), true);
    assert.equal(shouldAdvance("queued", "sending"), true);
    assert.equal(shouldAdvance("sending", "delivered"), true);
    assert.equal(shouldAdvance("receiving", "received"), true);
    assert.equal(shouldAdvance("queued", "failed"), true);
});

test("a late event never moves a fax backwards", () => {
    assert.equal(shouldAdvance("sending", "queued"), false);
    assert.equal(shouldAdvance("sending", "processing"), false);
});

test("a finished fax stays finished", () => {
    /* These two are the ones that cost money: a delivered fax flipped to failed
       would be refunded, and a failed one flipped to delivered would not be. */
    assert.equal(shouldAdvance("delivered", "failed"), false);
    assert.equal(shouldAdvance("failed", "delivered"), false);
    assert.equal(shouldAdvance("delivered", "sending"), false);
    assert.equal(shouldAdvance("received", "receiving"), false);
    assert.equal(isFinalStatus("delivered"), true);
    assert.equal(isFinalStatus("received"), true);
    assert.equal(isFinalStatus("failed"), true);
    assert.equal(isFinalStatus("sending"), false);
});

const charged = {
    direction: "outbound", usageChargeDeducted: true, usageWebhookFulfilled: false,
    usageCreditsDeducted: 0.02, usageWalletDeducted: 0.029,
};

test("a charged outbound fax that fails is refunded exactly what was taken", () => {
    assert.deepEqual(refundFor(charged, "failed"), { action: "refund", credits_deducted: 0.02, wallet_deducted: 0.029 });
});

test("nothing is refunded unless the fax failed", () => {
    assert.deepEqual(refundFor(charged, "delivered"), { action: "none" });
    assert.deepEqual(refundFor(charged, "sending"), { action: "none" });
});

test("a fax is never refunded twice, and never refunded what was not charged", () => {
    assert.deepEqual(refundFor({ ...charged, usageWebhookFulfilled: true }, "failed"), { action: "none" });
    assert.deepEqual(refundFor({ ...charged, usageChargeDeducted: false }, "failed"), { action: "none" });
    assert.deepEqual(refundFor({ ...charged, usageCreditsDeducted: 0, usageWalletDeducted: 0 }, "failed"), { action: "none" });
    assert.deepEqual(refundFor(null, "failed"), { action: "none" });
});

test("an inbound fax that fails refunds nobody - nobody was charged", () => {
    assert.deepEqual(refundFor({ ...charged, direction: "inbound" }, "failed"), { action: "none" });
});

test("a negative or junk amount is treated as nothing", () => {
    assert.deepEqual(
        refundFor({ ...charged, usageCreditsDeducted: -5, usageWalletDeducted: 0.01 }, "failed"),
        { action: "refund", credits_deducted: 0, wallet_deducted: 0.01 },
    );
});

test("this company's own uploaded document may be sent", () => {
    assert.deepEqual(
        checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/1727-contract.pdf`), COMPANY, ORIGINS),
        { ok: true, fileName: "1727-contract.pdf" },
    );
    assert.deepEqual(
        checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/my%20scan.pdf`), COMPANY, ORIGINS),
        { ok: true, fileName: "my scan.pdf" },
    );
});

test("another company's document may not", () => {
    const other = "99999999-2222-3333-4444-555555555555";
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${other}/fax/secret.pdf`), COMPANY, ORIGINS).ok, false);
});

test("a document from anywhere else may not", () => {
    assert.equal(checkMediaUrl(`https://evil.example/api/media/direct/${COMPANY}/fax/a.pdf`, COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${COMPANY}/recording/a.mp3`), COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl(doc(`/api/media/${COMPANY}/fax/a.pdf`), COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl("file:///etc/passwd", COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl("not a url", COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl("", COMPANY, ORIGINS).ok, false);
});

test("a path that climbs out of the fax folder may not", () => {
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/..%2F..%2Fsecret.pdf`), COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/a/b.pdf`), COMPANY, ORIGINS).ok, false);
    assert.equal(checkMediaUrl(doc(`/api/media/direct/${COMPANY}/fax/%E0%A4%A`), COMPANY, ORIGINS).ok, false);
});

test("with no origin configured the folder rule still holds", () => {
    assert.equal(checkMediaUrl(`https://anywhere.example/api/media/direct/${COMPANY}/fax/a.pdf`, COMPANY, []).ok, true);
    assert.equal(checkMediaUrl(`https://anywhere.example/api/media/direct/other/fax/a.pdf`, COMPANY, []).ok, false);
    assert.equal(checkMediaUrl(`https://anywhere.example/api/media/direct//fax/a.pdf`, "", []).ok, false);
});

test("the public origin comes from the settings the service already has", () => {
    assert.deepEqual(publicApiOrigins({ WEBHOOK_URL: "https://api.example.test/sms/webhook" }), ["https://api.example.test"]);
    assert.deepEqual(
        publicApiOrigins({ PUBLIC_API_URL: "https://a.example", WEBHOOK_URL: "https://b.example/x" }),
        ["https://a.example", "https://b.example"],
    );
    assert.deepEqual(publicApiOrigins({ WEBHOOK_URL: "nonsense" }), []);
    assert.deepEqual(publicApiOrigins({}), []);
});

test("the carrier's page count is a positive whole number or nothing", () => {
    assert.equal(carrierPages(7), 7);
    assert.equal(carrierPages("3"), 3);
    assert.equal(carrierPages(0), null);
    assert.equal(carrierPages(-1), null);
    assert.equal(carrierPages(1.5), null);
    assert.equal(carrierPages(undefined), null);
});
