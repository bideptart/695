import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import CircuitBreaker from "opossum";
import secret from "@/config/secret";

const tenantApi: any = axios.create();
const configuredTimeout = Number(secret.TENANT_API_TIMEOUT_MS || 30000);
const TENANT_TIMEOUT_MS = Number.isFinite(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : 30000;

export class TenantApiError extends Error {
    constructor(message: string, public statusCode: number) {
        super(message);
        this.name = "TenantApiError";
    }
}

const tenantBreaker: any = new CircuitBreaker(
    (config: AxiosRequestConfig) => tenantApi(config),
    {
        timeout: TENANT_TIMEOUT_MS + 2000,
        errorThresholdPercentage: 50,
        volumeThreshold: 5,
        rollingCountTimeout: 30000,
        resetTimeout: 30000,
        errorFilter: (error: any) => {
            const status = Number(error?.response?.status ?? 0);
            return status >= 400 && status < 500;
        },
    },
);

const toTenantApiError = (error: any, endpoint: string): TenantApiError => {
    if (error instanceof TenantApiError) return error;

    if (error?.code === "EOPENBREAKER") {
        return new TenantApiError(`Tenant API is temporarily unavailable #${endpoint}`, 503);
    }

    if (error?.code === "ETIMEDOUT" || error?.code === "ECONNABORTED") {
        return new TenantApiError(`Tenant API request timed out #${endpoint}`, 504);
    }

    if (error?.response) {
        const responseData = error.response.data;
        const message = responseData?.error?.message
            || responseData?.message
            || (typeof responseData === "string" ? responseData : "")
            || error?.message
            || "Tenant API request failed";

        return new TenantApiError(message, error.response.status);
    }

    return new TenantApiError(
        error?.message || "Tenant API request failed",
        error?.request ? 503 : 500,
    );
};

export class DirectTenantApiService {
    public static callTenantApi = async (
        endpoint: string,
        method: string = "GET",
        data?: any,
    ): Promise<AxiosResponse<any>> => {
        try {
            const tenantPort = secret.TENANT_PORT || 3001;
            const internalSecret = secret.PRIVATE_CALL_SECRET;

            if (!tenantPort) {
                throw new TenantApiError("TENANT_PORT is not configured", 500);
            }

            if (!internalSecret) {
                throw new TenantApiError("PRIVATE_CALL_SECRET is not configured", 500);
            }

            const config: AxiosRequestConfig = {
                method,
                url: `http://localhost:${tenantPort}/api/v1/${endpoint}`,
                headers: {
                    Authorization: `Bearer ${internalSecret}`,
                },
                timeout: TENANT_TIMEOUT_MS,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
            };

            const response = await tenantBreaker.fire(config);

            if (!response || response.status !== 200 || !response.data) {
                throw new TenantApiError("No response from tenant API", 500);
            }

            return response;
        } catch (error: any) {
            throw toTenantApiError(error, endpoint);
        }
    };
}
