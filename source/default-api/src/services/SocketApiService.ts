import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import CircuitBreaker from "opossum";
import winston from "winston";
import path from "path";
import fs from "fs";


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
const socketApi: any = axios.create();

const SOCKET_TIMEOUT_MS = 30000;
const SOCKET_BREAKER_TIMEOUT_MS = 32000;

// Define a custom error for Tenant API
export class SocketApiError extends Error {
    service: string;
    constructor(message: string, public statusCode: number) {
        super(message);
        this.name = "SocketApiError";
        this.service = "SOCKET";
    }
}

const breaker: any = new CircuitBreaker(
    (config: AxiosRequestConfig) => socketApi(config),
    {
        timeout: SOCKET_BREAKER_TIMEOUT_MS,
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
breaker.on("open", () => logger.warn("Socket API circuit opened"));
breaker.on("halfOpen", () =>
    logger.info("Socket API circuit half-open"),
);
breaker.on("close", () =>
    logger.info("Socket API circuit closed"),
);

export class SocketApiService {
    static callSocketApi = async (endpoint: string, method: string = "GET", data?: any): Promise<AxiosResponse<any>> => {
        try {
            const config: AxiosRequestConfig = {
                method: method,
                url: `${process.env.SOCKET_API_URL}/${endpoint}`,
                data: ["POST"].includes(method) ? data : undefined,
                timeout: SOCKET_TIMEOUT_MS,
            };

            const response = await breaker.fire(config);

            // Log successful API call
            logger.info(`Socket server call successful: ${config.url}`, {
                responseStatus: response.status,
                responseData: response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new SocketApiError("No response from socket API", 500);
            }

            return response;
        } catch (error: any) {
            // Log the error
            logger.error(`Socket server call failed: ${error.message}`, {
                error: error.stack,
                endpoint,
            });

            if (error instanceof SocketApiError) {
                throw error;
            } else if (error?.code === "EOPENBREAKER") {
                throw new SocketApiError(
                    `Socket API is temporarily unavailable #${endpoint}`,
                    503,
                );
            } else if (
                error?.code === "ETIMEDOUT" ||
                error?.code === "ECONNABORTED"
            ) {
                throw new SocketApiError(
                    `Socket API request timed out #${endpoint}`,
                    504,
                );
            } else if (error.response) {
                const errorMessage = error?.response?.data?.error?.message ? error?.response?.data?.error?.message : error?.message;
                throw new SocketApiError(`Socket server: ${errorMessage}`, error.response.status);
            } else if (error.request) {
                throw new SocketApiError(
                    error?.message || "Socket API request did not receive a response",
                    500,
                );
            } else {
                throw new SocketApiError(`Socket server call failed: ${error.message}`, 500);
            }
        }
    };
}
