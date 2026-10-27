import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import axiosRetry from "axios-retry";
import CircuitBreaker from "opossum";
import winston from "winston";
import path from "path";
import fs from "fs";
import secret from "@/config/secret";
import { IUser } from "@/RequestWithUser";

// Logger setup
const logDir = path.join(__dirname, "../../logs");

// Ensure the log directory exists
if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, {
        recursive: true
    });
}

// Get today's date for log file naming
const isoDate = new Date().toISOString();
const ymdDate = isoDate.substring(0, 10); // e.g., 2024-10-11

// Configure Winston logger
const logger = winston.createLogger({
    level: "info",
    format: winston.format.combine(
        /*MCM_NOTIFY_LOG_REDACT_V1*/ require("@/helpers/McmNotifyLogRedactV1").winstonFormat(winston),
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
const smsApi: any = axios.create();

// Configure axios-retry
axiosRetry(smsApi, {
    retries: 3, // Retry up to 3 times
    retryDelay: (retryCount) => {
        return 2 ** retryCount * 1000; // Exponential backoff (2^retryCount seconds)
    },
    retryCondition: (error) => {
        // Retry on specific error conditions (e.g., network errors, server errors)
        return error.code === "ECONNREFUSED" || error.response?.status >= 500;
    },
});

// Define a custom error for Tenant API
export class SmsApiError extends Error {
    constructor(message: string, public statusCode: number) {
        super(message);
        this.name = "SmsApiError";
    }
}

// Circuit breaker configuration
const circuitBreakerOptions = {
    timeout: 10000, // If tenant API takes longer than 3s, consider it failed
    errorThresholdPercentage: 50, // Open circuit after 50% failed requests
    resetTimeout: 10000, // Wait 10 seconds before trying again
};

const breaker = new CircuitBreaker(smsApi, circuitBreakerOptions);

// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () =>
    logger.info("Circuit breaker half-open, testing the API"),
);
breaker.on("close", () =>
    logger.info("Circuit breaker closed, API healthy again"),
);

export class SmsApiService {
    // Method to call the sms API
    static callSmsApi = async (endpoint: string, method: string = "GET", data?: any, user?: IUser): Promise<AxiosResponse<any>> => {
        try {
            const secureCode = String(secret.PRIVATE_CALL_SECRET || "").trim();
            const headers = {
                "X-Tenant-company_uuid": user?.companyUuid,
                "X-User-uuid": user?.userUuid,
                "X-User-role_id": user?.roleId,
                "X-User-extension": user?.extension,
                "X-User-caller_id": user?.userCallerId,
                "x-secure-code": secureCode,
            };

            const config: AxiosRequestConfig = {
                method: method,
                url: `${secret.SMS_API_URL}/${endpoint}`,
                headers: headers,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
            };

            // Wrap API call with circuit breaker
            // const response = await breaker.fire(config);
            const response = await smsApi(config);

            // Log successful API call
            logger.info(`Sms API call successful: ${config.url}`, {
                responseStatus: response.status,
                responseData: response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new SmsApiError("No response from tenant API", 500);
            }

            return response;
        } catch (error: any) {
            // Log the error
            logger.error(`Sms API call failed: ${error?.message}`, {
                error: error?.stack,
                endpoint,
            });

            if (error.response) {
                console.log(`Sms API returned error Data: ${error?.response?.data}`);
                throw new SmsApiError(
                    `${error?.response?.data?.error?.message} #SMS`,
                    error.response.status,
                );
            } else if (error.request) {
                throw new SmsApiError(error, 500);
            } else {
                throw new SmsApiError(`${error?.message} #SMS`, 500);
            }
        }
    };
}
