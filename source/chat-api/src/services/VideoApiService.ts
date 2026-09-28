import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import axiosRetry from "axios-retry";
import CircuitBreaker from "opossum";
import winston from "winston";
import path from "path";
import fs from "fs";
import secret from "@/config/secret";
import { IUserDataInterface } from "@/interfaces/IUserDataInterface";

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
    winston.format.json(),
  ),
  transports: [
    new winston.transports.File({
      filename: path.join(logDir, `errors-${ymdDate}.log`),
      level: "error",
    }),
    new winston.transports.File({
      filename: path.join(logDir, `combined-${ymdDate}.log`),
    }),
  ],
});

// Create an axios instance
const meetApi: any = axios.create();

// Configure axios-retry
axiosRetry(meetApi, {
  retries: 3,
  retryDelay: (retryCount) => {
    return 2 ** retryCount * 1000;
  },
  retryCondition: (error) => {
    return error.code === "ECONNREFUSED" || error.response?.status >= 500;
  },
});

// Define a custom error for Meet API
export class MeetApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
  ) {
    super(message);
    this.name = "MeetApiError";
  }
}

// Circuit breaker configuration
const circuitBreakerOptions = {
  timeout: 10000,
  errorThresholdPercentage: 50,
  resetTimeout: 10000,
};

const breaker = new CircuitBreaker(meetApi, circuitBreakerOptions);

// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () =>
  logger.info("Circuit breaker half-open, testing the API"),
);
breaker.on("close", () =>
  logger.info("Circuit breaker closed, API healthy again"),
);

export class MeetService {
  static callMeetApi = async (
    endpoint: string,
    method: string = "GET",
    data?: any,
    user?: IUserDataInterface,
  ): Promise<AxiosResponse<any>> => {
    try {
      const headers = {
        authorization: `Bearer ${secret.PRIVATE_CALL_SECRET}`,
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
        url: `${secret.MEET_API_URL}/${endpoint}`,
        headers: headers,
        data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
      };

      // const response = await breaker.fire(config);
      const response = await meetApi(config);

      logger.info(`Meet API call successful: ${config.url}`, {
        responseCode: response.status,
      });

      if (!response || response.status !== 200 || !response.data) {
        throw new MeetApiError("No response from meet API", 500);
      }

      return response;
    } catch (error: any) {
      logger.error(`Meet API call failed: ${error?.message}`, {
        error: error?.stack,
        endpoint,
      });

      if (error.response) {
//         console.log(`Meet API returned error Data: ${error?.response?.data}`);
        throw new MeetApiError(
          `${error?.response?.data?.error?.message} #Meet`,
          error.response.status,
        );
      } else if (error.request) {
        throw new MeetApiError(error, 500);
      } else {
        throw new MeetApiError(`${error?.message} #Meet`, 500);
      }
    }
  };
}
