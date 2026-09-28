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
    fs.mkdirSync(logDir, {
        recursive: true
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
const AIApi: any = axios.create();

// Configure axios-retry
axiosRetry(AIApi, {
    retries: 3, // Retry up to 3 times
    retryDelay: (retryCount) => {
        return 2 ** retryCount * 1000; // Exponential backoff (2^retryCount seconds)
    },
    retryCondition: (error: any) => {
        // Retry on specific error conditions (e.g., network errors, server errors)
        return error.code === "ECONNREFUSED" || error.response?.status >= 500;
    },
});

// Define a custom error for Tenant API
export class AIApiError extends Error {
    service: string;
    constructor(
        message: string,
        public statusCode: number,
    ) {
        super(message);
        this.service = 'AI';
        this.name = "AIApiError";
    }
}

// Circuit breaker configuration
const circuitBreakerOptions = {
    timeout: 10000, // If tenant API takes longer than 3s, consider it failed
    errorThresholdPercentage: 50, // Open circuit after 50% failed requests
    resetTimeout: 10000, // Wait 10 seconds before trying again
};

const breaker = new CircuitBreaker(AIApi, circuitBreakerOptions);

// Circuit breaker events
breaker.on("open", () => logger.warn("Circuit breaker opened"));
breaker.on("halfOpen", () =>
    logger.info("Circuit breaker half-open, testing the API"),
);
breaker.on("close", () =>
    logger.info("Circuit breaker closed, API healthy again"),
);
 //const AI_API_URL =process.env.AI_API_URL;
 const AI_API_URL ="https://ai.mycountrymobile.com:8443";

export class AIApiService {
    // Method to call the AI API

   

    public static async callAIProcess(action: string, postData: Record<string, any> = {}): Promise<any> {
        try {
            const response: AxiosResponse<any> = await axios.post(`https://ai.mycountrymobile.com:8443${action}`, postData, {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
            });
            
            return response.data;
        } catch (error: any) {            
            if (error?.response?.status) {                
                throw new Error(`${error?.response?.data?.error}`);
            }
           throw new Error(error?.message);
        }
    }

    public static async getCallAIProcess(action: string): Promise<any> {
        try {
            const response: AxiosResponse<any> = await axios.get(`https://ai.mycountrymobile.com:8443${action}`);
            
            return response.data;
        } catch (error: any) {          
            if (error?.response?.status) {                
               throw new Error(`${error?.response?.data?.error}`);
            }
           throw new Error(error?.message);
        }
    }
}