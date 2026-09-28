import mongoose, { Connection } from "mongoose";
import dotenv from 'dotenv';
dotenv.config();

const DB_CONNECTION_STR = process.env.DB_CONNECTION_STR;
const DB_NAME_MONGO = process.env.DB_NAME_MONGO;

let retries = 0;
const maxRetries = 3;

export async function initializeDB(): Promise<void> {
    try {
        await mongoose.connect(DB_CONNECTION_STR!, {
            dbName: DB_NAME_MONGO,
            maxPoolSize: 15,
            serverSelectionTimeoutMS: 10000, // recommended
        });

        console.log("Connected to the mongodb successfully");
        //mongoose.set("debug", process.env.NODE_ENV !== "production");
        // Events
        mongoose.connection.on("disconnected", () => {
            console.warn("Mongodb connection lost. Reconnecting...");
        });

        mongoose.connection.on("error", (err: any) => {
            console.error("Mongodb error:", err);
        });
    } catch (error) {
        console.error("Initial Mongodb connection failed:", error);

        if (retries < maxRetries) {
            retries++;
            const timeout = retries * 2000;
            console.log(`Retrying in ${timeout / 1000}s (${retries}/${maxRetries})...`);
            setTimeout(initializeDB, timeout);
        } else {
            console.error("Max retries reached.");
            process.exit(1);
        }
    }
}

// Graceful shutdown
process.on("SIGINT", async () => {
    await mongoose.connection.close();
    console.log("Database connection closed due to application termination");
    process.exit(0);
});
