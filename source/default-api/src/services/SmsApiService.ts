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

const SMS_TIMEOUT_MS = 30000;
const SMS_BREAKER_TIMEOUT_MS = 32000;

// Define a custom error for Tenant API
export class SmsApiError extends Error {
    service: string;
    constructor(
        message: string,
        public statusCode: number,
    ) {
        super(message);
        this.service = 'SMS';
        this.name = "SmsApiError";
    }
}

const breaker: any = new CircuitBreaker(
    (config: AxiosRequestConfig) => smsApi(config),
    {
        timeout: SMS_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("SMS API circuit opened"));
breaker.on("halfOpen", () =>
    logger.info("SMS API circuit half-open"),
);
breaker.on("close", () =>
    logger.info("SMS API circuit closed"),
);

export class SmsApiService {
    // Method to call the sms API
    static callSmsApi = async (endpoint: string, method: string = "GET", data?: any, user?: Partial<IAuth>): Promise<AxiosResponse<any>> => {
        try {
            const headers = {
                "X-Tenant-company_uuid": user?.company_uuid || data?.uuid || data?.company_uuid || 'null',
                "X-User-role": user?.role,
                "X-User-uuid": user?.uuid,
                "X-User-extension": user?.extension,
                "X-User-caller_id": user?.caller_id,
                "X-db-name": user?.db_name,
            };

            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.SMS_PORT}/api/v1/${endpoint}`,
                headers: headers,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
                timeout: SMS_TIMEOUT_MS,
            };

            const response = await breaker.fire(config);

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

            if (error instanceof SmsApiError) {
                throw error;
            } else if (error?.code === "EOPENBREAKER") {
                throw new SmsApiError(
                    `SMS API is temporarily unavailable #${endpoint}`,
                    503,
                );
            } else if (
                error?.code === "ETIMEDOUT" ||
                error?.code === "ECONNABORTED"
            ) {
                throw new SmsApiError(
                    `SMS API request timed out #${endpoint}`,
                    504,
                );
            } else if (error.response) {
                const responseData = error?.response?.data;
                const responseMessage =
                    responseData?.error?.message ||
                    responseData?.message ||
                    error?.message ||
                    "SMS API request failed";

                throw new SmsApiError(responseMessage, error.response.status);
            } else if (error.request) {
                throw new SmsApiError(
                    error?.message || "SMS API request did not receive a response",
                    500,
                );
            } else {
                throw new SmsApiError(`${error?.message}`, 500);
            }
        }
    };
}
