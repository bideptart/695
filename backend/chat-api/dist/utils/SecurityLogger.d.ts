/**
 * Security Logger Utility
 * Logs security events to a dedicated log file
 */
declare class SecurityLogger {
    private static isTestEnvironment;
    private static shouldLogToConsole;
    private static getLogFilePath;
    private static writeLog;
    static error(message: string, data?: any): void;
    static warn(message: string, data?: any): void;
    static info(message: string, data?: any): void;
}
export default SecurityLogger;
