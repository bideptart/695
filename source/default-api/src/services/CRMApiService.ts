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
const crmApi: any = axios.create();

const CRM_TIMEOUT_MS = 30000;
const CRM_BREAKER_TIMEOUT_MS = 32000;

// Define a custom error for Contact API
export class crmApiError extends Error {
    service: string;
    constructor(message: string, public statusCode: number) {
        super(message);
        this.name = "crmApiError";
        this.service = "CRM";
    }
}

const breaker: any = new CircuitBreaker(
    (config: AxiosRequestConfig) => crmApi(config),
    {
        timeout: CRM_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("CRM API circuit opened"));
breaker.on("halfOpen", () =>
    logger.info("CRM API circuit half-open"),
);
breaker.on("close", () =>
    logger.info("CRM API circuit closed"),
);

export class CRMApiService {
    // Method to call the contact API
    static callCRMApi = async (endpoint: string, method: string = "GET", data?: any, user?: IAuth | any, queryParams?: any): Promise<AxiosResponse<any>> => {

        try {
            const headers = {
                "X-Tenant-company_uuid": user?.company_uuid,
                "X-User-uuid": user?.uuid,
                "X-User-name": `${user?.first_name} ${user?.last_name}`,
                "X-Site-uuid": user?.site_uuid,
                "x-User-Domain": user?.domain,
                "X-User-role_id": user?.role,
                "X-User-extension": user?.extension,
                "X-User-caller_id": user?.caller_id,
            };

            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.CRM_INTEGRATION_PORT}/api/v1/${endpoint}`,
                headers: headers,
                params: queryParams ? queryParams : method === 'GET' ? data : undefined,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
                timeout: CRM_TIMEOUT_MS,
            };

            const response = await breaker.fire(config);

            // Log successful API call
            logger.info(`Contact API call successful: ${config.url}`, {
                responseStatus: response.status,
                responseData: response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new crmApiError("No response from CRM_INTEGRATION API", 500);
            }

            return response;
        } catch (error: any) {
            logger.error(`CRM API call failed: ${error?.message}`, {
                error: error?.stack,
                endpoint,
            });

            if (error instanceof crmApiError) {
                throw error;
            }

            if (error?.code === "EOPENBREAKER") {
                throw new crmApiError(
                    `CRM API is temporarily unavailable #${endpoint}`,
                    503,
                );
            }

            if (
                error?.code === "ETIMEDOUT" ||
                error?.code === "ECONNABORTED"
            ) {
                throw new crmApiError(
                    `CRM API request timed out #${endpoint}`,
                    504,
                );
            }

            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 500;
                const errorData = error.response?.data || error.message;
                throw new crmApiError(`CRMApiService error: ${JSON.stringify(errorData)}`, status);
            }

            throw new crmApiError(error?.message || "CRM API request failed", 500);
        }
    };
}
