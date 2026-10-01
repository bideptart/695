import secret from "@/config/secret";
import axios from "axios";
import { publicApiOrigins } from "@/helpers/fax";

/**
 * Puts a received fax where the portal's own uploads live, and returns the
 * address the portal can open it at.
 *
 * It goes through default-api's internal upload route - the same one the
 * recorder uses - so storage quotas and the media service stay in one place.
 */
export class FaxMediaStore {
    static async store(companyUuid: string, faxId: string, pdf: Buffer): Promise<{ url: string; fileName: string }> {
        const origin = publicApiOrigins(process.env)[0];
        if (!origin) throw new Error("no public API address is configured (PUBLIC_API_URL or WEBHOOK_URL)");
        const internalSecret = String(secret.PRIVATE_CALL_SECRET ?? "").trim();
        if (!internalSecret) throw new Error("PRIVATE_CALL_SECRET is not configured");

        const signed = await axios.post(
            `${String(secret.MAIN_API_URL ?? "").replace(/\/+$/, "")}/api/media/direct/upload/url`,
            { uuid: companyUuid, type: "fax", file_name: `inbound-${faxId}.pdf` },
            { headers: { Authorization: `Bearer ${internalSecret}` }, timeout: 15000 },
        );
        const result = signed?.data?.data?.result;
        if (!result?.url || !result?.file_name) throw new Error("the media service returned no upload address");

        await axios.put(result.url, pdf, {
            headers: { "Content-Type": "application/pdf" },
            timeout: 30000,
            maxBodyLength: 30 * 1024 * 1024,
        });

        return {
            fileName: String(result.file_name),
            url: `${origin}/api/media/direct/${encodeURIComponent(companyUuid)}/fax/${encodeURIComponent(String(result.file_name))}`,
        };
    }
}
