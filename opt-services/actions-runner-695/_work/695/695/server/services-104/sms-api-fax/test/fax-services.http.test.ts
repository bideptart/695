/**
 * The two services that talk to the outside - the carrier and our media store -
 * against local HTTP servers standing in for them. No real network.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { AddressInfo } from "node:net";

let server: http.Server;
let base = "";
const seen: Array<{ method: string; url: string; auth: string; body: any; type: string }> = [];
let carrierReply: { status: number; body: any } = { status: 200, body: { data: { id: "fax-abc", status: "queued" } } };

before(async () => {
    server = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
            const raw = Buffer.concat(chunks);
            let body: any = raw;
            try { body = JSON.parse(raw.toString("utf8")); } catch { /* binary */ }
            seen.push({ method: req.method!, url: req.url!, auth: String(req.headers.authorization || ""), body, type: String(req.headers["content-type"] || "") });
            const send = (status: number, payload: any) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(payload)); };
            if (req.method === "POST" && req.url === "/telnyx/faxes") return send(carrierReply.status, carrierReply.body);
            if (req.method === "GET" && req.url === "/carrier-media/in.pdf") { res.writeHead(200, { "Content-Type": "application/pdf" }); return res.end("%PDF-1.4 received"); }
            if (req.method === "POST" && req.url === "/api/media/direct/upload/url") {
                if (req.headers.authorization !== "Bearer internal-secret") return send(401, { error: { message: "Unauthorized Access #2" } });
                return send(200, { success: true, data: { result: { url: `${base}/bucket/put-here`, file_name: `1727-${body.file_name}` } } });
            }
            if (req.method === "PUT" && req.url === "/bucket/put-here") return send(200, {});
            return send(404, {});
        });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.TELNYX_API_URL = `${base}/telnyx`;
    process.env.MAIN_API_URL = base;
    process.env.PRIVATE_CALL_SECRET = "internal-secret";
    process.env.WEBHOOK_URL = "https://api.example.test/sms/webhook";
});
after(() => server.close());

const request = { apiKey: "KEY123", connectionId: "3061048511446386562", from: "+12125550100", to: "+14155550199", mediaUrl: "https://api.example.test/api/media/direct/c/fax/a.pdf", storePreview: true, previewFormat: "pdf" };

test("the carrier is asked to send with the application id, the numbers and the document", async () => {
    const { FaxCarrierService } = await import("@/services/FaxCarrierService");
    seen.length = 0;
    carrierReply = { status: 200, body: { data: { id: "fax-abc", status: "queued" } } };
    const sent = await FaxCarrierService.send(request);
    assert.deepEqual(sent, { id: "fax-abc", status: "queued" });
    assert.equal(seen[0].auth, "Bearer KEY123");
    assert.deepEqual(seen[0].body, {
        connection_id: "3061048511446386562", from: "+12125550100", to: "+14155550199",
        media_url: "https://api.example.test/api/media/direct/c/fax/a.pdf", store_preview: true, preview_format: "pdf",
    });
});

test("the carrier is not asked to keep a preview unless the send asks for one", async () => {
    const { FaxCarrierService } = await import("@/services/FaxCarrierService");
    const plain = { connection_id: "3061048511446386562", from: "+12125550100", to: "+14155550199", media_url: "https://api.example.test/api/media/direct/c/fax/a.pdf" };
    carrierReply = { status: 200, body: { data: { id: "fax-abc", status: "queued" } } };
    for (const storePreview of [false, undefined]) {
        seen.length = 0;
        await FaxCarrierService.send({ ...request, storePreview });
        assert.deepEqual(seen[0].body, plain, String(storePreview));
    }
    /* Not even with a format named: a format is how a preview is kept, not a request for one. */
    seen.length = 0;
    const { storePreview: _asked, ...unasked } = request;
    await FaxCarrierService.send(unasked);
    assert.deepEqual(seen[0].body, plain);
});

test("carrier errors are turned into something the sender can act on", async () => {
    const { FaxCarrierService, FaxCarrierError } = await import("@/services/FaxCarrierService");
    const failsWith = async (status: number, text: RegExp) => {
        await assert.rejects(FaxCarrierService.send(request), (error: any) => {
            assert.ok(error instanceof FaxCarrierError);
            assert.equal(error.status, status);
            assert.match(error.message, text);
            return true;
        });
    };
    carrierReply = { status: 422, body: { errors: [{ title: "Invalid", detail: "The 'to' number is not a valid fax destination" }] } };
    await failsWith(422, /not a valid fax destination/);

    /* Our key is wrong. That must never reach the browser as a 401. */
    carrierReply = { status: 401, body: { errors: [{ detail: "Authentication failed" }] } };
    await failsWith(502, /credentials/);
    carrierReply = { status: 403, body: {} };
    await failsWith(502, /credentials/);

    carrierReply = { status: 503, body: {} };
    await failsWith(502, /could not be reached/);

    carrierReply = { status: 200, body: { data: {} } };
    await failsWith(502, /no fax id/);
});

test("a received fax is downloaded, uploaded through default-api, and given a public address", async () => {
    const { FaxCarrierService } = await import("@/services/FaxCarrierService");
    const { FaxMediaStore } = await import("@/services/FaxMediaStore");
    seen.length = 0;
    const pdf = await FaxCarrierService.download(`${base}/carrier-media/in.pdf`);
    assert.equal(pdf.toString("utf8"), "%PDF-1.4 received");

    const stored = await FaxMediaStore.store("company-1", "fax-xyz", pdf);
    const ask = seen.find((s) => s.url === "/api/media/direct/upload/url")!;
    assert.equal(ask.auth, "Bearer internal-secret");
    assert.deepEqual(ask.body, { uuid: "company-1", type: "fax", file_name: "inbound-fax-xyz.pdf" });
    const put = seen.find((s) => s.method === "PUT")!;
    assert.equal(put.type, "application/pdf");
    assert.equal(Buffer.from(put.body).toString("utf8"), "%PDF-1.4 received");
    assert.deepEqual(stored, {
        fileName: "1727-inbound-fax-xyz.pdf",
        url: "https://api.example.test/api/media/direct/company-1/fax/1727-inbound-fax-xyz.pdf",
    });
});

test("storing refuses to guess when the service is not configured", async () => {
    const { FaxMediaStore } = await import("@/services/FaxMediaStore");
    const saved = process.env.WEBHOOK_URL;
    delete process.env.WEBHOOK_URL;
    try {
        await assert.rejects(FaxMediaStore.store("company-1", "fax-xyz", Buffer.from("x")), /no public API address/);
    } finally {
        process.env.WEBHOOK_URL = saved;
    }
});
