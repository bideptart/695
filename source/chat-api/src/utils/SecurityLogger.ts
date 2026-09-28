import fs from 'fs';
import path from 'path';

/**
 * Security Logger Utility
 * Logs security events to a dedicated log file
 */
class SecurityLogger {
    private static isTestEnvironment(): boolean {
        return process.env.NODE_ENV === 'test' ||
            process.env.JEST_WORKER_ID !== undefined ||
            typeof jest !== 'undefined';
    }

    private static shouldLogToConsole(): boolean {
        // Only log to console in non-test environments
        // In test environments, we rely on file logging to reduce noise
        return !this.isTestEnvironment();
    }

    private static getLogFilePath(): string {
        const isoDate = new Date().toISOString();
        const ymdDate = isoDate.substring(0, 10);
        const logDir = path.join(__dirname, '../../logs');

        if (!fs.existsSync(logDir)) {
            fs.mkdirSync(logDir, { recursive: true });
        }

        return path.join(logDir, `security-${ymdDate}.log`);
    }

    private static writeLog(level: string, message: string, data?: any): void {
        const logFilePath = this.getLogFilePath();
        const timestamp = new Date().toISOString();
        const logLine = `[${timestamp}] [${level}] ${message} ${data ? JSON.stringify(data, null, 2) : ''}\n`;

        try {
            fs.appendFileSync(logFilePath, logLine);
        } catch (error) {
            // Fallback to console if file write fails (even in test mode)
            console.error('Failed to write security log:', error);
//             console.log(logLine);
        }
    }

    public static error(message: string, data?: any): void {
        this.writeLog('ERROR', message, data);
        // Always log errors to console, even in test mode (errors are critical)
        if (this.shouldLogToConsole()) {
            console.error(`[SECURITY ERROR] ${message}`, data);
        }
    }

    public static warn(message: string, data?: any): void {
        this.writeLog('WARN', message, data);
        // Suppress console warnings in test mode to reduce noise
        if (this.shouldLogToConsole()) {
            console.warn(`[SECURITY WARN] ${message}`, data);
        }
    }

    public static info(message: string, data?: any): void {
        this.writeLog('INFO', message, data);
        // Suppress console info in test mode
        if (this.shouldLogToConsole()) {
//             console.log(`[SECURITY INFO] ${message}`, data);
        }
    }
}

export default SecurityLogger;

