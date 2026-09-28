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
const videoApi: any = axios.create();

const VIDEO_TIMEOUT_MS = 30000;
const VIDEO_BREAKER_TIMEOUT_MS = 32000;

// Define a custom error for Video API
export class VideoApiError extends Error {
    service: string;
    constructor(
        message: string,
        public statusCode: number,
    ) {
        super(message);
        this.service = "VIDEO";
        this.name = "VideoApiError";
    }
}

const breaker: any = new CircuitBreaker(
    (config: AxiosRequestConfig) => videoApi(config),
    {
        timeout: VIDEO_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("Video API circuit opened"));
breaker.on("halfOpen", () =>
    logger.info("Video API circuit half-open"),
);
breaker.on("close", () =>
    logger.info("Video API circuit closed"),
);

export class VideoApiService {
    static callVideoApi = async (
        endpoint: string,
        method: string = "POST",
        data?: any,
        user?: IAuth,
    ): Promise<AxiosResponse<any>> => {
        try {
            const headers = {
                "X-Tenant-company_uuid": user?.company_uuid,
                "X-User-uuid": user?.uuid,
                "X-Site-uuid": user?.site_uuid,
                "X-User-role": user?.role,
                "X-User-extension": user?.extension,
                "X-User-caller_id": user?.caller_id,
                "X-User-name": `${user?.first_name} ${user?.last_name || ""}`,
                "X-User-email": user?.email,
            };


            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.VIDEO_PORT}/api/v1/${endpoint}`,
                headers: headers,
                data: ["POST", "PATCH", "DELETE"].includes(method)
                    ? data
                    : undefined,
                timeout: VIDEO_TIMEOUT_MS,
            };

            const response = await breaker.fire(config);

            // Log successful API call
            logger.info(`Video server call successful: ${config.url}`, {
                responseStatus: response.status,
                responseData: response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new VideoApiError("No response from video API", 500);
            }

            return response;
        } catch (error: any) {
            // Log the error
            logger.error(`Video server call failed: ${error.message}`, {
                error: error.stack,
                endpoint,
            });

            if (error instanceof VideoApiError) {
                throw error;
            } else if (error?.code === "EOPENBREAKER") {
                throw new VideoApiError(
                    `Video API is temporarily unavailable #${endpoint}`,
                    503,
                );
            } else if (
                error?.code === "ETIMEDOUT" ||
                error?.code === "ECONNABORTED"
            ) {
                throw new VideoApiError(
                    `Video API request timed out #${endpoint}`,
                    504,
                );
            } else if (error.response) {
                const responseMessage =
                    error?.response?.data?.error?.message ||
                    error?.response?.data?.message ||
                    error?.message;
                throw new VideoApiError(
                    `${responseMessage}`,
                    error.response.status,
                );
            } else if (error.request) {
                throw new VideoApiError(
                    error?.message || "Video API request did not receive a response",
                    500,
                );
            } else {
                throw new VideoApiError(`${error?.message}`, 500);
            }
        }
    };
}
