"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DBMiddleware = void 0;
const database_1 = __importDefault(require("../config/database"));
const DBMiddleware = async (req, res, next) => {
    try {
        const dbName = req.headers["x-db-name"];
        if (!dbName) {
            res.status(400).json({ message: "Database name not provided in headers" });
            return; // Do not proceed to next middleware
        }
        const sequelizeInstance = (0, database_1.default)(dbName);
        // Test the connection
        await sequelizeInstance.authenticate();
        console.log(`Connected to database: ${dbName}`);
        // Attach the connection to the request object
        req.sequelizeInstance = sequelizeInstance;
        next(); // Proceed to the next middleware
    }
    catch (error) {
        console.error("Database connection error:", error);
        res.status(500).json({ message: "Unable to connect to database" });
    }
};
exports.DBMiddleware = DBMiddleware;
//# sourceMappingURL=DBMiddleware.js.map