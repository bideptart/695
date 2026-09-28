import secret from "@/config/secret";
import axios, { Method } from "axios";

export class AlertApiService {
    private static getBaseUrl(): string {
        return String(
            secret.SECURITY_ALERT_API_URL || "http://127.0.0.1:3022/api/v1",
        ).replace(/\/+$/, "");
    }

    private static getHeaders() {
        return {
            "Content-Type": "application/json",
            "x-secure-code": String(secret.PRIVATE_CALL_SECRET || "").trim(),
        };
    }

    private static extractResult(response: any) {
        return response?.data?.data?.result ?? response?.data?.result ?? response?.data;
    }

    private static async request(path: string, method: Method, data?: any): Promise<any> {
        const baseUrl = this.getBaseUrl();

        if (!baseUrl || !secret.PRIVATE_CALL_SECRET) {
            return null;
        }

        const response = await axios({
            url: `${baseUrl}${path}`,
            method,
            data,
            timeout: 10000,
            headers: this.getHeaders(),
        });

        return this.extractResult(response);
    }

    public static async ingestAlert(data: any): Promise<any> {
        return this.request("/internal/alerts/ingest", "POST", data);
    }

    public static async checkActionBlock(data: any): Promise<any> {
        return this.request("/internal/actions/check", "POST", data);
    }

    public static async evaluateAction(data: any): Promise<any> {
        return this.request("/internal/actions/evaluate", "POST", data);
    }
}
