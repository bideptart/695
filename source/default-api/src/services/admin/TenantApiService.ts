import { IAuth } from "@/interfaces/IRequest";
import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import axiosRetry from "axios-retry";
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
const tenantApi: any = axios.create();

// Configure axios-retry
axiosRetry(tenantApi, {
  retries: 3, // Retry up to 3 times
  retryDelay: (retryCount) => {
    return 2 ** retryCount * 1000; // Exponential backoff (2^retryCount seconds)
  },
  retryCondition: (error) => {
    // Retry on specific error conditions (e.g., network errors, server errors)
    return error?.code === "ECONNREFUSED";
  },
});

// Define a custom error for Tenant API
export class TenantApiError extends Error {
  service: string;
  constructor(
    message: string,
    public statusCode: number,
  ) {
    super(message);
    this.name = "TenantApiError";
    this.service = "TENANT";
  }
}

// Circuit breaker configuration
const circuitBreakerOptions = {
  timeout: 30000, // If tenant API takes longer than 30s, consider it failed
  errorThresholdPercentage: 60, // Open circuit after 60% failed requests
  volumeThreshold: 10,
  rollingCountTimeout: 30000,
  resetTimeout: 15000, // Wait 15 seconds before trying again
};

const breaker = new CircuitBreaker(tenantApi, circuitBreakerOptions);

// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () =>
  logger.info("Circuit breaker half-open, testing the API"),
);
breaker.on("close", () =>
  logger.info("Circuit breaker closed, API healthy again"),
);

export class TenantApiService {
  // Method to call the tenant API
  static callTenantApi = async (
    tenantDbName: string,
    endpoint: string,
    method: string = "GET",
    data?: any,
    user?: IAuth,
  ): Promise<AxiosResponse<any>> => {
    try {
      const headers = {
        "X-DB-Name": tenantDbName,
        "X-User-uuid": user?.uuid,
        "X-User-company_uuid": user?.company_uuid ?? data?.company_uuid,
        "X-User-extension": user?.extension,
        "X-User-role": user?.role,
        "X-User-caller_id": user?.caller_id,
      };

      const config: AxiosRequestConfig = {
        method: method,
        url: `http://localhost:${process.env.TENANT_PORT}/api/v1/${endpoint}`,
        headers: headers,
        data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
      };

      // Wrap API call with circuit breaker
      // const response = await breaker.fire(config);
      const response = await tenantApi(config);

      // Log successful API call
      logger.info(`Tenant API call successful: ${config.url}`, {
        tenantDbName,
        responseStatus: response.status,
        responseData: response.data,
      });

      // Optionally check if response is empty and throw an error
      if (!response || response.status !== 200 || !response.data) {
        throw new TenantApiError("No response from tenant API", 500);
      }

      return response;
    } catch (error: any) {
      // Log the error
      logger.error(`Tenant API call failed: ${error.message}`, {
        error: error.stack,
        tenantDbName,
        endpoint,
      });

      if (error.response) {
        const errorMessage =
          typeof error.response.data?.error?.message === 'string'
            ? error.response.data.error.message
            : JSON.stringify(error.response.data?.message ?? error.response.data);

        throw new TenantApiError(
          `${errorMessage}`,
          error.response.status
        );
      } else if (error.request) {
        throw new TenantApiError(error, 500);
      } else {
        throw new TenantApiError(
          `Tenant API call failed: ${error.message}`,
          500,
        );
      }
    }
  };
}
