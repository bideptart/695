import { IAuth } from "@/interfaces/IRequest";
import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import CircuitBreaker from "opossum";
import winston from "winston";
import path from "path";
import fs from "fs";

// Logger setup
const logDir = path.join(__dirname, "../../logs");

// Ensure the log directory exists
if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
}

// Get today's date for log file naming
const isoDate = new Date().toISOString();
const ymdDate = isoDate.substring(0, 10); // e.g., 2024-10-11

// Configure Winston logger
const logger = winston.createLogger({
    level: "info",
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json(), // Logs in structured JSON format
    ),
    transports: [
        // Error log file (e.g., /logs/errors-YYYY-MM-DD.log)
        new winston.transports.File({
            filename: path.join(logDir, `errors-${ymdDate}.log`),
            level: "error",
        }),
        // Combined log file (e.g., /logs/combined-YYYY-MM-DD.log)
        new winston.transports.File({
            filename: path.join(logDir, `combined-${ymdDate}.log`),
        }),
    ],
});

// Create an axios instance
const tenantApi: any = axios.create();

const configuredTenantTimeout = Number(
    process.env.TENANT_API_TIMEOUT_MS || 30000,
);
const TENANT_TIMEOUT_MS = Number.isFinite(configuredTenantTimeout) && configuredTenantTimeout > 0 ? configuredTenantTimeout : 30000;
const TENANT_BREAKER_TIMEOUT_MS = TENANT_TIMEOUT_MS + 2000;

// Define a custom error for Tenant API
export class TenantApiError extends Error {
    service: string;
    constructor(
        message: string,
        public statusCode: number,
    ) {
        super(message);
        this.service = "TENANT";
        this.name = "TenantApiError";
    }
}

const breaker: any = new CircuitBreaker(
    (config: AxiosRequestConfig) => tenantApi(config),
    {
        timeout: TENANT_BREAKER_TIMEOUT_MS,
        errorThresholdPercentage: 60,
        volumeThreshold: 10,
        rollingCountTimeout: 30000,
        resetTimeout: 15000,
        errorFilter: (error: any) => {
            const statusCode = Number(error?.response?.status ?? 0);
            return statusCode >= 400 && statusCode < 500;
        },
    },
);

// Circuit breaker events
breaker.on("open", () => logger.warn("Tenant API circuit opened"));
breaker.on("halfOpen", () =>
    logger.info("Tenant API circuit half-open"),
);
breaker.on("close", () =>
    logger.info("Tenant API circuit closed"),
);

const toTenantApiError = (error: any, endpoint: string): TenantApiError => {
    if (error instanceof TenantApiError) {
        return error;
    }

    if (error?.code === "EOPENBREAKER") {
        return new TenantApiError(
            `Tenant API is temporarily unavailable #${endpoint}`,
            503,
        );
    }

    if (
        error?.code === "ETIMEDOUT" ||
        error?.code === "ECONNABORTED"
    ) {
        return new TenantApiError(
            `Tenant API request timed out #${endpoint}`,
            504,
        );
    }

    if (error?.response) {
        const responseData = error.response.data;
        const responseMessage =
            responseData?.error?.message ||
            responseData?.message ||
            (typeof responseData === "string" ? responseData : "") ||
            error?.message ||
            "Tenant API request failed";

        return new TenantApiError(responseMessage, error.response.status);
    }

    if (error?.request) {
        return new TenantApiError(
            error?.message || "Tenant API request did not receive a response",
            500,
        );
    }

    return new TenantApiError(
        `Tenant API call failed: ${error?.message || "Unknown error"}`,
        500,
    );
};

export class TenantApiService {
    // Method to call the tenant API
    static callTenantApi = async (
        tenantDbName: string,
        endpoint: string,
        method: string = "GET",
        data?: any,
        user?: IAuth | any,
    ): Promise<AxiosResponse<any>> => {
        try {
            const headers = {
                "X-DB-Name": tenantDbName,
                "X-User-uuid": user?.uuid,
                "X-User-company_uuid": user?.company_uuid,
                "X-User-extension": user?.extension,
                "X-User-role": user?.role,
                "X-User-caller_id": user?.caller_id,
                "X-User-name": user?.first_name + " " + user?.last_name,
            };

            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.TENANT_PORT}/api/v1/${endpoint}`,
                headers: headers,
                timeout: TENANT_TIMEOUT_MS,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
            };
            const response = await breaker.fire(config);

            // Log successful API call
            logger.info(`Tenant API call successful: ${config.url}`, {
                tenantDbName,
                responseStatus: response.status,
                responseData: response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new TenantApiError("No response from tenant API", 500);
            }

            return response;
        } catch (error: any) {
            // Log the error
            logger.error(`Tenant API call failed: ${error.message}`, {
                error: error.stack,
                tenantDbName,
                endpoint,
            });

            throw toTenantApiError(error, endpoint);
        }
    };
    static callTenantApiMutiDB = async (
        tenantDbName: string,
        endpoint: string,
        method: string = "GET",
        data?: any,
        user?: IAuth,
    ): Promise<AxiosResponse<any>> => {
        try {
            const headers = {
                "X-DB-Name": tenantDbName,
                "X-User-uuid": user?.uuid,
                "X-User-company_uuid": user?.company_uuid,
                "X-User-extension": user?.extension,
                "X-User-role": user?.role,
                "X-User-caller_id": user?.caller_id,
                "X-User-name": `${user?.first_name} ${user?.last_name}`,
            };

            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.TENANT_PORT}/api/v1/${endpoint}`,
                headers: headers,
                timeout: TENANT_TIMEOUT_MS,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
            };

            const response = await breaker.fire(config);

            logger.info(`Tenant API call successful: ${config.url}`, {
                tenantDbName,
                responseStatus: response.status,
                responseData: response.data,
            });

            if (!response || response.status !== 200 || !response.data) {
                throw new TenantApiError("No response from tenant API", 500);
            }

            return response;
        } catch (error: any) {
            logger.error(`Tenant API call failed: ${error?.message}`, {
                error: error?.stack,
                tenantDbName,
                endpoint,
            });

            throw toTenantApiError(error, endpoint);
        }
    };
}
