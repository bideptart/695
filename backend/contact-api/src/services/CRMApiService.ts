import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import axiosRetry from "axios-retry";
import CircuitBreaker from "opossum";
import winston from "winston";
import path from "path";
import fs from "fs";

import secret from "../config/secret"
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

// Configure axios-retry
axiosRetry(crmApi, {
    retries: 3, // Retry up to 3 times
    retryDelay: (retryCount) => {
        return 2 ** retryCount * 1000; // Exponential backoff (2^retryCount seconds)
    },
    retryCondition: (error: any) => {
        // Retry on specific error conditions (e.g., network errors, server errors)
        return error.code === "ECONNREFUSED" || error.response?.status >= 500;
    }
});

// Define a custom error for Contact API
export class crmApiError extends Error {
    constructor(message: string, public statusCode: number) {
        super(message); this.name = "crmApiError";
    }
}

// Circuit breaker configuration
const circuitBreakerOptions = {
    timeout: 10000, // If contact API takes longer than 3s, consider it failed
    errorThresholdPercentage: 50, // Open circuit after 50% failed requests
    resetTimeout: 10000, // Wait 10 seconds before trying again
};

const breaker = new CircuitBreaker(crmApi, circuitBreakerOptions);

// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () =>
    logger.info("Circuit breaker half-open, testing the API"),
);
breaker.on("close", () =>
    logger.info("Circuit breaker closed, API healthy again"),
);

export class CRMApiService {
    // Method to call the contact API
    static callCRMApi = async (endpoint: string, method: string = "GET", data?: any, user?: any): Promise<AxiosResponse<any>> => {
        try {
            const headers = {
                "X-Tenant-company_uuid": user?.companyUuid,
                "X-User-uuid": user?.userUuid,
                "X-User-name": `${user?.first_name} ${user?.last_name}`,
                "X-Site-uuid": user?.siteUuid,
                "x-User-Domain": user?.domain,
                "X-User-role_id": user?.roleId,
                "X-User-extension": user?.extension,
                "X-User-caller_id": user?.userCallerId,
            };

            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${secret.CRM_INTEGRATION_PORT}/api/v1/${endpoint}`,
                headers: headers,
                params: method === 'GET' ? data : undefined,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
            };

            // Wrap API call with circuit breaker
            // const response = await breaker.fire(config);
            const response = await crmApi(config);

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
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 500;
                const errorData = error.response?.data || error.message;
                console.error("CRMApiService ~ errorData:", errorData)

                throw new crmApiError(`CRMApiService error: ${JSON.stringify(errorData)}`, status);
            }
            else {
                // Non-Axios errors
                console.error("CRMApiService ~ error.message:", error.message || error);
                throw new crmApiError(error.message, 500);
            }
        }
    };
}
