import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import axiosRetry from "axios-retry";
import fs from "fs";
import path from "path";
import winston from "winston";

const logDir = path.join(__dirname, "../../logs");

// Ensure the log directory exists
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

const ymdDate = new Date().toISOString().substring(0, 10); // e.g., 2024-10-11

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

// const AI_API_URL = (secret.AI_API_URL ?? "https://ai.mycountrymobile.com:8443").replace(/\/+$/, "");

const AIApi: any = axios.create({
  baseURL: process.env.AI_API_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

axiosRetry(AIApi, {
  retries: 3,
  retryDelay: (retryCount) => {
    return 2 ** retryCount * 1000;
  },
  retryCondition: (error: any) => {
    return error.code === "ECONNREFUSED" || error.response?.status >= 500;
  },
});

export class AIApiError extends Error {
  service: string;

  constructor(
    message: string,
    public statusCode: number,
  ) {
    super(message);
    this.service = "AI";
    this.name = "AIApiError";
  }
}

const normalizeAction = (action: string): string =>
  action.startsWith("/") ? action : `/${action}`;

const getErrorMessage = (error: any): string => {
  const responseError = error?.response?.data?.error;
  if (typeof responseError === "string") {
    return responseError;
  }
  if (responseError?.message) {
    return responseError.message;
  }
  return error?.message || "AI API request failed";
};

export class AIApiService {
  private static async request<T>(config: AxiosRequestConfig): Promise<T> {
    try {
      const response = (await AIApi.request(config)) as AxiosResponse<T>;
      logger.info("AI API call successful", {
        method: config.method,
        url: config.url,
        responseStatus: response.status,
      });
      return response.data;
    } catch (error: any) {
      const message = getErrorMessage(error);
      const statusCode = error?.response?.status ?? 500;

      logger.error("AI API call failed", {
        method: config.method,
        url: config.url,
        statusCode,
        error: message,
      });

      throw new AIApiError(message, statusCode);
    }
  }

  public static async callAIProcess(
    action: string,
    postData: Record<string, any> = {},
  ): Promise<any> {
    return this.request({
      method: "POST",
      url: normalizeAction(action),
      data: postData,
    });
  }

  public static async getCallAIProcess(action: string): Promise<any> {
    return this.request({
      method: "GET",
      url: normalizeAction(action),
    });
  }
}
