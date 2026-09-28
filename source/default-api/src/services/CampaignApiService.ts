import axios, { AxiosRequestConfig } from "axios";
import fs from "fs";
import CircuitBreaker from "opossum";
import path from "path";
import FormData from "form-data";
import winston from "winston";

// Logger setup
const logDir = path.join(__dirname, "../../logs");

// Ensure the log directory exists
if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, {
        recursive: true,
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
const CampaignApi: any = axios.create();

const CAMPAIGN_TIMEOUT_MS = 30000;
const CAMPAIGN_UPLOAD_TIMEOUT_MS = 120000;
const CAMPAIGN_BREAKER_TIMEOUT_MS = 32000;
const CAMPAIGN_UPLOAD_BREAKER_TIMEOUT_MS = 125000;

// Define a custom error for Campaign API
export class CampaignApiError extends Error {
    service: string;
    constructor(message: string, public statusCode: number) {
        super(message);
        this.name = "CampaignApiError";
        this.service = "CAMPAIGN";
    }
}

const createCampaignBreaker = (name: string, timeout: number): any => {
    const breaker: any = new CircuitBreaker(
        (config: AxiosRequestConfig) => CampaignApi(config),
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
        logger.warn("Campaign API circuit opened", { breaker: name }),
    );
    breaker.on("halfOpen", () =>
        logger.info("Campaign API circuit half-open", { breaker: name }),
    );
    breaker.on("close", () =>
        logger.info("Campaign API circuit closed", { breaker: name }),
    );

    return breaker;
};

const campaignBreaker = createCampaignBreaker("standard", CAMPAIGN_BREAKER_TIMEOUT_MS);
const campaignUploadBreaker = createCampaignBreaker("upload", CAMPAIGN_UPLOAD_BREAKER_TIMEOUT_MS);

export class CampaignApiService {
    // Method to call the sms API
    static callCampaignApi = async (
        endpoint: string,
        method: string = "GET",
        data?: any,
        user?: any,
    ): Promise<any> => {
        try {
            const isUploadEndpoint =
                endpoint === "lead/upload" || endpoint === "dnc/upload";

            if (isUploadEndpoint) {
                logger.info("Campaign upload proxy payload shape", {
                    endpoint,
                    method,
                    hasFile: !!data?.file,
                    fileName: data?.file?.originalname,
                    mimeType: data?.file?.mimetype,
                    size: data?.file?.size,
                    hasBuffer: !!data?.file?.buffer,
                    bodyKeys: Object.keys(data?.body || {}),
                    groupId: data?.body?.groupId,
                    countryPrefix: data?.body?.countryPrefix,
                    strictCountryCode: data?.body?.strictCountryCode,
                });
            }

            const companyUuid = user?.companyId ?? user?.company_uuid;
            const userUuid = user?.userId ?? user?.uuid;
            const callerId = user?.callerId ?? user?.caller_id;
            const username =
                user?.username ??
                [user?.first_name, user?.last_name]
                    .filter(Boolean)
                    .join(" ")
                    .trim();

            const headers = {
                "X-db-name": user?.db_name,
                "X-User-company_uuid": companyUuid
                    ? String(companyUuid)
                    : undefined,
                "X-User-role": user?.role,
                "X-User-user_uuid": userUuid ? String(userUuid) : undefined,
                "X-User-username": username || undefined,
                "X-User-extension": user?.extension,
                "X-User-callerId": callerId,
                "X-User-domain": user?.domain,
                "X-user-fromName": callerId,
            };

            let requestData: any = ["POST", "PATCH", "DELETE"].includes(method)
                ? data
                : undefined;
            let requestHeaders: any = { ...headers };

            if (isUploadEndpoint) {
                const uploadFile = data?.file;
                const uploadBody = data?.body || {};
                const formData = new FormData();

                if (!uploadFile) {
                    throw new CampaignApiError("File is required", 422);
                }

                if (uploadFile?.buffer) {
                    formData.append("file", uploadFile.buffer, {
                        filename: uploadFile?.originalname || "upload.csv",
                        contentType:
                            uploadFile?.mimetype || "application/octet-stream",
                    });
                } else if (uploadFile?.path && fs.existsSync(uploadFile.path)) {
                    formData.append(
                        "file",
                        fs.createReadStream(uploadFile.path),
                        {
                            filename:
                                uploadFile?.originalname ||
                                path.basename(uploadFile.path),
                            contentType:
                                uploadFile?.mimetype ||
                                "application/octet-stream",
                        },
                    );
                } else {
                    throw new CampaignApiError(
                        "Uploaded file payload is invalid",
                        422,
                    );
                }

                Object.entries(uploadBody).forEach(([key, value]) => {
                    if (value !== undefined && value !== null) {
                        formData.append(key, String(value));
                    }
                });

                requestData = formData;
                requestHeaders = {
                    ...requestHeaders,
                    ...formData.getHeaders(),
                };
            }

            const config: AxiosRequestConfig = {
                method: method,
                url: `http://localhost:${process.env.CAMPAIGN_PORT}/api/v1/campaign/${endpoint}`,
                headers: requestHeaders,
                data: requestData,
                maxBodyLength: Infinity,
                timeout: isUploadEndpoint ? CAMPAIGN_UPLOAD_TIMEOUT_MS : CAMPAIGN_TIMEOUT_MS,
            };

            const activeBreaker = isUploadEndpoint
                ? campaignUploadBreaker
                : campaignBreaker;
            const response = await activeBreaker.fire(config);

            // Log successful API call
            logger.info(`Campaign Service API call successful: ${config.url}`, {
                responseStatus: response.status,
                responseData: response.data,
            });

            // Optionally check if response is empty and throw an error
            if (!response || response.status !== 200 || !response.data) {
                throw new CampaignApiError(
                    `No response from ${endpoint} API`,
                    500,
                );
            }

            return response;
        } catch (error: any) {
            if (endpoint === "lead/upload" || endpoint === "dnc/upload") {
                logger.error("Campaign upload proxy request failed", {
                    endpoint,
                    method,
                    hasFile: !!data?.file,
                    fileName: data?.file?.originalname,
                    mimeType: data?.file?.mimetype,
                    size: data?.file?.size,
                    hasBuffer: !!data?.file?.buffer,
                    bodyKeys: Object.keys(data?.body || {}),
                });
            }

            // Log the error
            logger.error(`${endpoint} API call failed: ${error?.message}`, {
                error: error?.stack,
                endpoint,
            });

            if (error instanceof CampaignApiError) {
                throw error;
            } else if (error?.code === "EOPENBREAKER") {
                throw new CampaignApiError(
                    `Campaign API is temporarily unavailable #${endpoint}`,
                    503,
                );
            } else if (
                error?.code === "ETIMEDOUT" ||
                error?.code === "ECONNABORTED"
            ) {
                throw new CampaignApiError(
                    `Campaign API request timed out #${endpoint}`,
                    504,
                );
            } else if (error.response) {
                const responseData = error?.response?.data;
                const responseMessage =
                    responseData?.error?.message ||
                    responseData?.message ||
                    error?.message ||
                    "Campaign API request failed";

                throw new CampaignApiError(
                    `${responseMessage} #${endpoint}`,
                    error.response.status,
                );
            } else if (error.request) {
                throw new CampaignApiError(
                    `${error?.message || "Campaign API request did not receive a response"} #${endpoint}`,
                    500,
                );
            } else {
                throw new CampaignApiError(
                    `${error?.message} #${endpoint}`,
                    500,
                );
            }
        }
    };
}
