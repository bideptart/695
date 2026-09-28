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

// Get today's date for log file naming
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
const ContactApi: any = axios.create();

// Configure axios-retry
axiosRetry(ContactApi, {
  retries: 3, // Retry up to 3 times
  retryDelay: (retryCount) => {
    return 2 ** retryCount * 1000; // Exponential backoff (2^retryCount seconds)
  },
  retryCondition: (error) => {
    // Retry on specific error conditions (e.g., network errors, server errors)
    return error?.code === "ECONNREFUSED";
  },
});

// Define a custom error for Contact API
export class ContactApiError extends Error {
  constructor(message: string, public statusCode: number) {
    super(message);
    this.name = "ContactApiError";
  }
}

// Circuit breaker configuration
const circuitBreakerOptions = {
  timeout: 30000, // If Contact API takes longer than 30s, consider it failed
  errorThresholdPercentage: 60, // Open circuit after 60% failed requests
  volumeThreshold: 10,
  rollingCountTimeout: 30000,
  resetTimeout: 15000, // Wait 15 seconds before trying again
};

const breaker = new CircuitBreaker(ContactApi, circuitBreakerOptions);

// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () =>
  logger.info("Circuit breaker half-open, testing the API")
);
breaker.on("close", () =>
  logger.info("Circuit breaker closed, API healthy again")
);

export class ContactApiService {
  // Method to call the Contact API
  static callContactApi = async (
    endpoint: string,
    method: string = "GET",
    data?: any,
    user?: IAuth,
    queryParams?: Record<string, any> // Optional query parameters
  ): Promise<AxiosResponse<any>> => {
    try {
      const headers = {
        "X-User-uuid": user?.uuid,
        "X-User-company_uuid": user?.company_uuid,
      };
      // Serialize queryParams to a query string
      const queryString = queryParams
        ? `?${new URLSearchParams(queryParams).toString()}`
        : "";
      const config: AxiosRequestConfig = {
        method: method,
        url: `http://127.0.0.1:${process.env.CONTACT_PORT}/contact/${endpoint}${queryString}`,
        headers: headers,
        data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
      };


      // Wrap API call with circuit breaker
      // const response = await breaker.fire(config);
      const response = await ContactApi(config);

      // Log successful API call
      logger.info(`Contact API call successful: ${config.url}`, {
        responseStatus: response.status,
        responseData: response.data,
      });

      // Optionally check if response is empty and throw an error
      if (!response || response.status !== 200 || !response.data) {
        throw new ContactApiError("No response from Contact API", 500);
      }

      return response;
    } catch (error: any) {
      // Log the error
      logger.error(`Contact API call failed: ${error.message}`, {
        error: error.stack,
        endpoint,
      });

      if (error.response) {

        throw new ContactApiError(
          `${error?.response?.data?.message}`,
          error.response.status
        );
      } else if (error.request) {
        throw new ContactApiError(error, 500);
      } else {
        throw new ContactApiError(
          `Contact API call failed: ${error.message}`,
          500
        );
      }
    }
  };

  static fetchContactByPhone = async (endpoint: string, user?: any): Promise<AxiosResponse<any>> => {
    try {
      const headers = {
        "X-User-uuid": user?.uuid,
        "X-User-company_uuid": user?.company_uuid,
      };

      const config: AxiosRequestConfig = {
        method: 'GET',
        url: `http://localhost:${process.env.CONTACT_PORT}/contact/${endpoint}`,
        headers: headers
      };

      // Wrap API call with circuit breaker
      // const response = await breaker.fire(config);
      const response = await ContactApi(config);

      // Log successful API call
      logger.info(`Contact API call successful: ${config.url}`, {
        responseStatus: response.status,
        responseData: response.data,
      });

      // Optionally check if response is empty and throw an error
      if (!response || response.status !== 200 || !response.data) {
        throw new ContactApiError("No response from Contact API", 500);
      }

      return response.data;
    } catch (error: any) {
      // Log the error
      logger.error(`Contact API call failed: ${error.message}`, {
        error: error.stack,
        endpoint,
      });

      if (error.response) {

        throw new ContactApiError(
          `${error?.response?.data?.message}`,
          error.response.status
        );
      } else if (error.request) {
        throw new ContactApiError(error, 500);
      } else {
        throw new ContactApiError(
          `Contact API call failed: ${error.message}`,
          500
        );
      }
    }
  };
}
