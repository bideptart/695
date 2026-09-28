import axios, { Method } from "axios";

export class SecurityAlertApiService {
    private static getBaseUrl(): string {
        return String(
            process.env.SECURITY_ALERT_API_URL || "http://127.0.0.1:3022/api/v1",
        ).replace(/\/+$/, "");
    }

    private static getHeaders() {
        return {
            "Content-Type": "application/json",
            "x-secure-code": String(process.env.PRIVATE_CALL_SECRET || "").trim(),
        };
    }

    private static extractResult(response: any) {
        return (
            response?.data?.data?.result ?? response?.data?.result ?? response?.data
        );
    }

    private static async request(path: string, method: Method, data?: any) {
        const response = await axios({
            url: `${this.getBaseUrl()}${path}`,
            method,
            data,
            timeout: 15000,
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

    public static async evaluateGuard(data: any): Promise<any> {
        return this.request("/internal/guards/evaluate", "POST", data);
    }

    public static async bootstrapOtpCountries(data: any): Promise<any> {
        return this.request("/internal/otp/countries/bootstrap", "POST", data);
    }

    public static async checkOtpCountry(data: any): Promise<any> {
        return this.request("/internal/otp/countries/check", "POST", data);
    }

    public static async validateOtpDestination(data: any): Promise<any> {
        return this.request("/internal/otp/destination/validate", "POST", data);
    }

    public static async listAlerts(data: any): Promise<any> {
        return this.request("/admin/alerts/list", "POST", data);
    }

    public static async getAlertDetail(uuid: string): Promise<any> {
        return this.request(`/admin/alerts/${uuid}`, "GET");
    }

    public static async getAlertRules(): Promise<any> {
        return this.request("/admin/alerts/rules", "GET");
    }

    public static async saveAlertRules(data: any): Promise<any> {
        return this.request("/admin/alerts/rules", "PUT", data);
    }

    public static async getAlertRecipients(): Promise<any> {
        return this.request("/admin/alerts/recipients", "GET");
    }

    public static async saveAlertRecipients(data: any): Promise<any> {
        return this.request("/admin/alerts/recipients", "PUT", data);
    }

    public static async listOtpCountries(): Promise<any> {
        return this.request("/admin/otp/countries", "GET");
    }

    public static async saveOtpCountries(data: any): Promise<any> {
        return this.request("/admin/otp/countries", "PUT", data);
    }

    public static async acknowledgeAlert(
        uuid: string,
        actorUuid?: string,
    ): Promise<any> {
        return this.request(`/admin/alerts/${uuid}/acknowledge`, "POST", {
            actor_uuid: actorUuid || null,
        });
    }

    public static async resolveAlert(
        uuid: string,
        actorUuid?: string,
    ): Promise<any> {
        return this.request(`/admin/alerts/${uuid}/resolve`, "POST", {
            actor_uuid: actorUuid || null,
        });
    }

    public static async releaseAlertBlock(
        uuid: string,
        actorUuid?: string,
    ): Promise<any> {
        return this.request(`/admin/alerts/${uuid}/release-block`, "POST", {
            actor_uuid: actorUuid || null,
        });
    }
}
