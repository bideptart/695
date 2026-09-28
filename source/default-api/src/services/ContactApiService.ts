import { IAuth } from "@/interfaces/IRequest";
import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import CircuitBreaker from "opossum";
import winston from "winston";
import path from "path";
import fs from "fs";
import { Readable } from "stream";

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
const contactApi: any = axios.create();

const CONTACT_TIMEOUT_MS = 30000;
const CONTACT_LONG_RUNNING_TIMEOUT_MS = 120000;
const CONTACT_BREAKER_TIMEOUT_MS = 32000;
const CONTACT_LONG_RUNNING_BREAKER_TIMEOUT_MS = 125000;

// Define a custom error for Contact API
export class ContactApiError extends Error {
    service: string;
    constructor(message: string, public statusCode: number) {
        super(message);
        this.name = "ContactApiError";
        this.service = "CONTACT";
    }
}

const createContactBreaker = (name: string, timeout: number): any => {
    const breaker: any = new CircuitBreaker(
        (config: AxiosRequestConfig) => contactApi(config),
        {
            timeout,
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

    breaker.on("open", () =>
        logger.warn("Contact API circuit opened", { breaker: name }),
    );
    breaker.on("halfOpen", () =>
        logger.info("Contact API circuit half-open", { breaker: name }),
    );
    breaker.on("close", () =>
        logger.info("Contact API circuit closed", { breaker: name }),
    );

    return breaker;
};

const contactBreaker = createContactBreaker("standard", CONTACT_BREAKER_TIMEOUT_MS);
const contactLongRunningBreaker = createContactBreaker("long-running", CONTACT_LONG_RUNNING_BREAKER_TIMEOUT_MS);

const isReadableStream = (value: unknown): value is Readable => value instanceof Readable;

const readStreamToString = async (stream: Readable): Promise<string> =>
    await new Promise((resolve, reject) => {
        let body = "";

        stream.setEncoding("utf8");
        stream.on("data", (chunk) => {
            body += chunk;
        });
        stream.on("end", () => resolve(body));
        stream.on("error", reject);
    });

export class ContactApiService {
    // Method to call the contact API
    static callContactApi = async (
        endpoint: string,
        method: string = "GET",
        data?: any,
        user?: IAuth | any,
        extraConfig: AxiosRequestConfig = {},
    ): Promise<AxiosResponse<any>> => {
        try {
            const isLongRunningRequest = endpoint === "contact/upload" || extraConfig?.responseType === "stream";
            const headers = {
                "X-Tenant-company_uuid": user?.company_uuid,
                "X-User-uuid": user?.uuid,
                "X-User-name": `${user?.first_name} ${user?.last_name}`,
                "X-Site-uuid": user?.site_uuid,
                "x-User-Domain": user?.domain,
                "X-User-role_id": user?.role,
                "X-User-extension": user?.extension,
                "X-User-caller_id": user?.caller_id,
                "X-db-name": user?.db_name || user?.db_name,
                "X-user-fromName": user?.caller_id,
            };

            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.CONTACT_PORT}/api/v1/${endpoint}`,
                ...extraConfig,
                headers: {
                    ...headers,
                    ...(extraConfig?.headers || {}),
                },
                params: method === "GET" ? data : extraConfig?.params,
                data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
                timeout: isLongRunningRequest ? CONTACT_LONG_RUNNING_TIMEOUT_MS : CONTACT_TIMEOUT_MS,
            };

            const activeBreaker = isLongRunningRequest ? contactLongRunningBreaker : contactBreaker;
            const response = await activeBreaker.fire(config);

            // Log successful API call
            logger.info(`Contact API call successful: ${config.url}`, {
                responseStatus: response.status,
                responseData: isReadableStream(response.data) ? "[stream]" : response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new ContactApiError("No response from contact API", 500);
            }

            return response;
        } catch (error: any) {
            // Log the error
            logger.error(`Contact API call failed: ${error?.message}`, {
                error: error?.stack,
                endpoint,
            });

            if (error instanceof ContactApiError) {
                throw error;
            } else if (error?.code === "EOPENBREAKER") {
                throw new ContactApiError(
                    `Contact API is temporarily unavailable #${endpoint}`,
                    503,
                );
            } else if (
                error?.code === "ETIMEDOUT" ||
                error?.code === "ECONNABORTED"
            ) {
                throw new ContactApiError(
                    `Contact API request timed out #${endpoint}`,
                    504,
                );
            } else if (error.response) {
                let errorMessage = error?.response?.data?.error?.message;
                if (isReadableStream(error?.response?.data)) {
                    const errorBody = await readStreamToString(error.response.data);

                    try {
                        const parsedBody = JSON.parse(errorBody);
                        errorMessage = parsedBody?.error?.message || parsedBody?.message || errorBody;
                    } catch {
                        errorMessage = errorBody || error?.message;
                    }
                } else {
                    errorMessage =
                        errorMessage || error?.response?.data?.message || error?.message;
                }

                throw new ContactApiError(`${errorMessage || error?.message}`, error?.response?.status);
            } else if (error.request) {
                throw new ContactApiError(
                    error?.message || "Contact API request did not receive a response",
                    500,
                );
            } else {
                throw new ContactApiError(`${error?.message}`, 500);
            }
        }
    };
}
