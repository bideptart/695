"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const winston_1 = __importDefault(require("winston"));
const logger = winston_1.default.createLogger({
    level: 'info', // Set the default log level (info, debug, warn, error)
    transports: [
        new winston_1.default.transports.Console({ format: winston_1.default.format.simple() }), // Log to console
        new winston_1.default.transports.File({ filename: 'logs/app.log' }) // Optionally log to a file
    ]
});
