// import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
// import axiosRetry from "axios-retry";
// import CircuitBreaker from "opossum";
// import winston from "winston";
// import path from "path";
// import fs from "fs";
// import secret from "@/config/secret";

// // Logger setup
// const logDir = path.join(__dirname, "../../logs");

// // Ensure the log directory exists
// if (!fs.existsSync(logDir)) {
//     fs.mkdirSync(logDir, { recursive: true });
// }

// const isoDate = new Date().toISOString();
// const ymdDate = isoDate.substring(0, 10); // e.g., 2024-10-11

// // Configure Winston logger
// const logger = winston.createLogger({
//     level: "info",
//     format: winston.format.combine(
//         winston.format.timestamp(),
//         winston.format.json(), // Logs in structured JSON format
//     ),
//     transports: [
//         // Error log file (e.g., /logs/errors-YYYY-MM-DD.log)
//         new winston.transports.File({
//             filename: path.join(logDir, `errors-${ymdDate}.log`),
//             level: "error",
//         }),
//         // Combined log file (e.g., /logs/combined-YYYY-MM-DD.log)
//         new winston.transports.File({
//             filename: path.join(logDir, `combined-${ymdDate}.log`),
//         }),
//     ],
// });

// // Create an axios instance
// const notificationApi: any = axios.create();

// // Configure axios-retry
// axiosRetry(notificationApi, {
//     retries: 3, // Retry up to 3 times
//     retryDelay: (retryCount) => {
//         return 2 ** retryCount * 1000; // Exponential backoff (2^retryCount seconds)
//     },
//     retryCondition: (error) => {
//         // Retry on specific error conditions (e.g., network errors, server errors)
//         return error.code === "ECONNREFUSED" || error.response?.status >= 500;
//     },
// });

// // Define a custom error for Notification API
// export class NotificationApiError extends Error {
//     constructor(message: string, public statusCode: number) {
//         super(message);
//         this.name = "NotificationApiError";
//     }
// }

// // Circuit breaker configuration
// const circuitBreakerOptions = {
//     timeout: 10000, // If notification API takes longer than 3s, consider it failed
//     errorThresholdPercentage: 50, // Open circuit after 50% failed requests
//     resetTimeout: 10000, // Wait 10 seconds before trying again
// };

// const breaker = new CircuitBreaker(notificationApi, circuitBreakerOptions);

// // Circuit breaker events
// breaker.on("open", () => logger.warn("Circuit breaker opened"));
// breaker.on("halfOpen", () =>
//     logger.info("Circuit breaker half-open, testing the API"),
// );
// breaker.on("close", () =>
//     logger.info("Circuit breaker closed, API healthy again"),
// );

// export class NotificationApiService {
//     static callNotificationApi = async (endpoint: string, method: string = "GET", data?: any, user?: any): Promise<AxiosResponse<any>> => {
//         try {
//             const headers = {
//                 "X-Tenant-company_uuid": user?.company_uuid,
//                 "X-User-uuid": user?.uuid,
//                 "X-User-role_id": user?.role_id,
//                 "X-User-extension": user?.extension,
//                 "X-User-caller_id": user?.caller_id,
//             };

//             const config: AxiosRequestConfig = {
//                 method: method,
//                 url: `${secret.NOTIFICATION_API_URL}/${endpoint}`,
//                 headers: headers,
//                 data: ["POST", "PATCH", "DELETE"].includes(method) ? data : undefined,
//             };

//             // Wrap API call with circuit breaker
//             // const response = await breaker.fire(config);
//             const response = await notificationApi(config);

//             // Log successful API call
//             logger.info(`Notification server call successful: ${config.url}`, {
//                 responseStatus: response.status,
//                 responseData: response.data,
//             });

//             // Optionally check if response is empty and throw an error
//             if (!response || response.status !== 200 || !response.data) {
//                 throw new NotificationApiError("No response from notification API", 500);
//             }

//             return response;
//         } catch (error: any) {
//             // Log the error
//             logger.error(`Notification server call failed: ${error.message}`, {
//                 error: error.stack,
//                 endpoint,
//             });

//             if (error.response) {
//                 throw new NotificationApiError(`${error?.response?.data?.error?.message} #Notification`, error.response.status);
//             } else if (error.request) {
//                 throw new NotificationApiError(error, 500);
//             } else {
//                 throw new NotificationApiError(`${error?.message} #Notification`, 500);
//             }
//         }
//     };
// }
