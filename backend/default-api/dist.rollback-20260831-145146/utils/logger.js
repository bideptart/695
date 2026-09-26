"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.Logger = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
class Logger {
    static getLogFile() {
        const date = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
        return path_1.default.join(Logger.logDir, `did-${date}.log`);
    }
    static ensureLogDir() {
        if (!fs_1.default.existsSync(Logger.logDir)) {
            fs_1.default.mkdirSync(Logger.logDir, { recursive: true });
        }
    }
    static write(level, source, message) {
        Logger.ensureLogDir();
        const logFile = Logger.getLogFile();
        const timestamp = new Date().toISOString();
        const logEntry = `[${timestamp}] [${level}] [${source}] ${message}\n`;
        fs_1.default.appendFileSync(logFile, logEntry, { encoding: "utf8" });
    }
    static info(source, message) {
        Logger.write("INFO", source, message);
    }
    static warn(source, message) {
        Logger.write("WARN", source, message);
    }
    static error(source, message) {
        Logger.write("ERROR", source, message);
    }
}
exports.Logger = Logger;
Logger.logDir = path_1.default.resolve(process.cwd(), "logs");
