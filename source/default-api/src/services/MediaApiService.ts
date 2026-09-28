import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import CircuitBreaker from "opossum";
import winston from "winston";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";

dotenv.config();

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
const mediaApi: any = axios.create();

const MEDIA_TIMEOUT_MS = 30000;
const MEDIA_BREAKER_TIMEOUT_MS = 32000;

// Define a custom error for Media API
export class MediaApiError extends Error {
    service: string
    constructor(message: string, public statusCode: number) {
        super(message);
        this.name = "MediaApiError";
        this.service = "MEDIA";
    }
}

const breaker: any = new CircuitBreaker(
    (config: AxiosRequestConfig) => mediaApi(config),
    {
        timeout: MEDIA_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("Media API circuit opened"));
breaker.on("halfOpen", () =>
    logger.info("Media API circuit half-open"),
);
breaker.on("close", () =>
    logger.info("Media API circuit closed"),
);

export class MediaApiService {
    // Method to call the media API
    static callMediaApi = async (endpoint: string, method: string = "GET", data?: any): Promise<AxiosResponse<any>> => {
        try {
            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.MEDIA_PORT}/api/v1/${endpoint}`,
                // headers: headers,
                data: ["POST", "DELETE"].includes(method) ? data : undefined,
                timeout: MEDIA_TIMEOUT_MS,
            };

            const response = await breaker.fire(config);

            // Log successful API call
            logger.info(`Media server call successful: ${config.url}`, {
                // tenantDbName,
                responseStatus: response.status,
                responseData: response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new MediaApiError("No response from media API", 500);
            }

            return response;
        } catch (error: any) {
            // Log the error
            logger.error(`Media server call failed: ${error.message}`, {
                error: error.stack,
                // tenantDbName,
                endpoint,
            });

            if (error instanceof MediaApiError) {
                throw error;
            } else if (error?.code === "EOPENBREAKER") {
                throw new MediaApiError(
                    `Media API is temporarily unavailable #${endpoint}`,
                    503,
                );
            } else if (
                error?.code === "ETIMEDOUT" ||
                error?.code === "ECONNABORTED"
            ) {
                throw new MediaApiError(
                    `Media API request timed out #${endpoint}`,
                    504,
                );
            } else if (error.response) {
                const errorMessage = (error?.response?.data?.message) ? error?.response?.data?.message : error?.response?.data?.error?.message;
                throw new MediaApiError(`${errorMessage}`, error.response.status);
            } else if (error.request) {
                throw new MediaApiError(
                    error?.message || "Media API request did not receive a response",
                    500,
                );
            } else {
                throw new MediaApiError(`${error?.message}`, 500);
            }
        }
    };
}
