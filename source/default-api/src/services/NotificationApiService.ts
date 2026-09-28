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
const notificationApi: any = axios.create();

const NOTIFICATION_TIMEOUT_MS = 30000;
const NOTIFICATION_BREAKER_TIMEOUT_MS = 32000;

// Define a custom error for Notification API
export class NotificationApiError extends Error {
    service: string;
    constructor(message: string, public statusCode: number) {
        super(message);
        this.name = "NotificationApiError";
        this.service = "NOTIFICATION";
    }
}

const breaker: any = new CircuitBreaker(
    (config: AxiosRequestConfig) => notificationApi(config),
    {
        timeout: NOTIFICATION_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("Notification API circuit opened"));
breaker.on("halfOpen", () =>
    logger.info("Notification API circuit half-open"),
);
breaker.on("close", () =>
    logger.info("Notification API circuit closed"),
);

export class NotificationApiService {
    static callNotificationApi = async (endpoint: string, method: string = "GET", data?: any, user?: IAuth): Promise<AxiosResponse<any>> => {
        try {
            const headers = {
                "X-Tenant-company_uuid": user?.company_uuid,
                "X-User-uuid": user?.uuid,
                // "X-User-role_id": user?.role,
                "X-User-extension": user?.extension,
                "X-User-caller_id": user?.caller_id,
            };

            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.NOTIFICATION_PORT}/api/v1/${endpoint}`,
                headers: headers,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
                timeout: NOTIFICATION_TIMEOUT_MS,
            };

            const response = await breaker.fire(config);

            // Log successful API call
            logger.info(`Notification server call successful: ${config.url}`, {
                responseStatus: response.status,
                responseData: response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new NotificationApiError("No response from notification API", 500);
            }

            return response;
        } catch (error: any) {
            // Log the error
            logger.error(`Notification server call failed: ${error.message}`, {
                error: error.stack,
                endpoint,
            });

            if (error instanceof NotificationApiError) {
                throw error;
            } else if (error?.code === "EOPENBREAKER") {
                throw new NotificationApiError(
                    `Notification API is temporarily unavailable #${endpoint}`,
                    503,
                );
            } else if (
                error?.code === "ETIMEDOUT" ||
                error?.code === "ECONNABORTED"
            ) {
                throw new NotificationApiError(
                    `Notification API request timed out #${endpoint}`,
                    504,
                );
            } else if (error.response) {
                const responseData = error?.response?.data;
                const responseMessage =
                    responseData?.error?.message ||
                    responseData?.message ||
                    error?.message ||
                    "Notification API request failed";

                throw new NotificationApiError(responseMessage, error.response.status);
            } else if (error.request) {
                throw new NotificationApiError(
                    error?.message || "Notification API request did not receive a response",
                    500,
                );
            } else {
                throw new NotificationApiError(`${error?.message}`, 500);
            }
        }
    };
}
