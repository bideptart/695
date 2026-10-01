import axios from "axios";

/* Overridable so the integration test can stand in for the carrier. */
const baseUrl = (): string => String(process.env.TELNYX_API_URL || "https://api.telnyx.com/v2").replace(/\/+$/, "");

export interface SendFaxRequest {
    apiKey: string;
    connectionId: string;
    from: string;
    to: string;
    mediaUrl: string;
    storePreview?: boolean;
    previewFormat?: string;
}

export class FaxCarrierError extends Error {
    constructor(message: string, public status: number) {
        super(message);
        this.name = "FaxCarrierError";
    }
}

export class FaxCarrierService {
    /** Hands a fax to Telnyx. Resolves with the carrier's record of it. */
    static async send(request: SendFaxRequest): Promise<{ id: string; status?: string }> {
        try {
            const response = await axios.post(
                `${baseUrl()}/faxes`,
                {
                    connection_id: request.connectionId,
                    from: request.from,
                    to: request.to,
                    media_url: request.mediaUrl,
                    ...(request.storePreview ? { store_preview: true, preview_format: request.previewFormat === "tiff" ? "tiff" : "pdf" } : {}),
                },
                { headers: { Authorization: `Bearer ${request.apiKey}` }, timeout: 20000 },
            );
            const fax = response?.data?.data;
            if (!fax?.id) {
                throw new FaxCarrierError("The fax carrier accepted the request but returned no fax id.", 502);
            }
            return { id: String(fax.id), status: fax.status };
        } catch (error: any) {
            if (error instanceof FaxCarrierError) throw error;
            const status = Number(error?.response?.status ?? 0);
            const detail = error?.response?.data?.errors?.[0]?.detail || error?.response?.data?.errors?.[0]?.title;
            if (status === 401 || status === 403) {
                /* Our credentials, not the sender's request. Never passed on as a
                   401: the portal reads that as an expired session. */
                throw new FaxCarrierError("The fax carrier rejected this platform's credentials. Please contact support.", 502);
            }
            if (status >= 400 && status < 500) {
                throw new FaxCarrierError(`The fax could not be sent: ${detail || "the carrier refused it"}.`, 422);
            }
            throw new FaxCarrierError("The fax carrier could not be reached. Nothing was sent; please try again.", 502);
        }
    }

    /** Fetches a received fax. The carrier's link is short-lived, so this runs as the webhook arrives. */
    static async download(url: string): Promise<Buffer> {
        const response = await axios.get(url, {
            responseType: "arraybuffer",
            timeout: 20000,
            maxContentLength: 30 * 1024 * 1024,
        });
        return Buffer.from(response.data);
    }
}
