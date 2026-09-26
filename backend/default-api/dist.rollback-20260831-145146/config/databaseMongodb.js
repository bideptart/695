"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.initializeDB = initializeDB;
const mongoose_1 = __importDefault(require("mongoose"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const DB_CONNECTION_STR = process.env.DB_CONNECTION_STR;
const DB_NAME_MONGO = process.env.DB_NAME_MONGO;
let retries = 0;
const maxRetries = 3;
function initializeDB() {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            yield mongoose_1.default.connect(DB_CONNECTION_STR, {
                dbName: DB_NAME_MONGO,
                maxPoolSize: 15,
                serverSelectionTimeoutMS: 10000, // recommended
            });
            console.log("Connected to the mongodb successfully");
            //mongoose.set("debug", process.env.NODE_ENV !== "production");
            // Events
            mongoose_1.default.connection.on("disconnected", () => {
                console.warn("Mongodb connection lost. Reconnecting...");
            });
            mongoose_1.default.connection.on("error", (err) => {
                console.error("Mongodb error:", err);
            });
        }
        catch (error) {
            console.error("Initial Mongodb connection failed:", error);
            if (retries < maxRetries) {
                retries++;
                const timeout = retries * 2000;
                console.log(`Retrying in ${timeout / 1000}s (${retries}/${maxRetries})...`);
                setTimeout(initializeDB, timeout);
            }
            else {
                console.error("Max retries reached.");
                process.exit(1);
            }
        }
    });
}
// Graceful shutdown
process.on("SIGINT", () => __awaiter(void 0, void 0, void 0, function* () {
    yield mongoose_1.default.connection.close();
    console.log("Database connection closed due to application termination");
    process.exit(0);
}));
