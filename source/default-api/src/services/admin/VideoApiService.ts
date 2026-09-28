import { IAuth } from "@/interfaces/IRequest";
import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import axiosRetry from "axios-retry";
import CircuitBreaker from "opossum";
import winston from "winston";
import path from "path";
import fs from "fs";
import { log } from "console";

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
    winston.format.json() // Logs in structured JSON format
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

// Configure axios-retry
axiosRetry(videoApi, {
  retries: 3, // Retry up to 3 times
  retryDelay: (retryCount) => {
    return 2 ** retryCount * 1000; // Exponential backoff (2^retryCount seconds)
  },
  retryCondition: (error: any) => {
    // Retry on specific error conditions (e.g., network errors, server errors)
    return error.code === "ECONNREFUSED" || error.response?.status >= 500;
  },
});

// Define a custom error for Video API
export class VideoApiError extends Error {
  service: string
  constructor(message: string, public statusCode: number) {
    super(message);
    this.name = "VideoApiError";
    this.service = 'VIDEO'
  }
}

// Circuit breaker configuration
const circuitBreakerOptions = {
  timeout: 30000, // If video API takes longer than 30s, consider it failed
  errorThresholdPercentage: 60, // Open circuit after 60% failed requests
  volumeThreshold: 10,
  rollingCountTimeout: 30000,
  resetTimeout: 15000, // Wait 15 seconds before trying again
};

const breaker = new CircuitBreaker(videoApi, circuitBreakerOptions);

// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () =>
  logger.info("Circuit breaker half-open, testing the API")
);
breaker.on("close", () =>
  logger.info("Circuit breaker closed, API healthy again")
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
        "X-Tenant-company_uuid": data?.company_uuid ?? "123",
        "X-User-uuid": user?.uuid,
        "X-Site-uuid": user?.site_uuid,
        // "X-User-role_id": user?.role,
        "X-User-extension": user?.extension,
        "X-User-caller_id": user?.caller_id,
      };


      const config: AxiosRequestConfig = {
        method: method,
        url: `http://localhost:${process.env.VIDEO_PORT}/api/v1/${endpoint}`,
        headers: headers,
        data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
      };


      // Wrap API call with circuit breaker
      // const response = await breaker.fire(config);
      const response = await videoApi(config);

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

      if (error.response) {
        throw new VideoApiError(
          `${error?.response?.data?.error?.message}`,
          error.response.status
        );
      } else if (error.request) {
        throw new VideoApiError(error, 500);
      } else {
        throw new VideoApiError(`${error?.message}`, 500);
      }
    }
  };
}
