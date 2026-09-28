import winston from "winston";


const logger = winston.createLogger({
    level: 'info',  // Set the default log level (info, debug, warn, error)
    transports: [
        new winston.transports.Console({ format: winston.format.simple() }),  // Log to console
        new winston.transports.File({ filename: 'logs/app.log' })  // Optionally log to a file
    ]
});