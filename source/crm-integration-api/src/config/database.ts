import { connect, connection } from "mongoose";
import secret from "./secret";
import { Logger } from "../utils/logger";

export const dbConnection = {
    url: secret.DB_CONNECTION_STR,
    options: {
        dbName: secret.DB_NAME,
        // useNewUrlParser: true,
        // useUnifiedTopology: true,
    },
};

export async function initializeDB(): Promise<void> {
    try {
        await connect(dbConnection.url, dbConnection.options);
        console.info("Connected to the database successfully");
        Logger.error("Connected to the database successfully", 'MONGODB');

        connection.on("disconnected", () => {
            console.warn("Database connection lost. Reconnecting...");
        });
    } catch (error) {
        console.error("Failed to connect to the database:", error);
        process.exit(1);
    }
}
