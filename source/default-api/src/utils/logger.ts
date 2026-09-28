import fs from "fs";
import path from "path";

export class Logger {
    private static logDir = path.resolve(process.cwd(), "logs");
    private static getLogFile() {
        const date = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
        return path.join(Logger.logDir, `did-${date}.log`);
    }

    private static ensureLogDir() {
        if (!fs.existsSync(Logger.logDir)) {
            fs.mkdirSync(Logger.logDir, { recursive: true });
        }
    }

    private static write(level: string, source: string, message: string) {
        Logger.ensureLogDir();
        const logFile = Logger.getLogFile();
        const timestamp = new Date().toISOString();
        const logEntry = `[${timestamp}] [${level}] [${source}] ${message}\n`;
        fs.appendFileSync(logFile, logEntry, { encoding: "utf8" });
    }

    static info(source: string, message: string) {
        Logger.write("INFO", source, message);
    }

    static warn(source: string, message: string) {
        Logger.write("WARN", source, message);
    }

    static error(source: string, message: string) {
        Logger.write("ERROR", source, message);
    }
}
