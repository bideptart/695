import { connect, connection, set } from "mongoose";
import secret from "./secret";

export const dbConnection = {
  url: secret.DB_CONNECTION_STR,
  options: {
    dbName: secret.DB_NAME_MONGODB,
  },
};

export async function initializeDB(): Promise<void> { 
  try {
    if (secret.NODE_ENV !== "production") {
      set("strictQuery", false); // for remove the warning
    }
    connect(dbConnection.url, dbConnection.options)
      .then(() => {
        console.info("Connected to the database successfully");
      })
      .catch((error) => {
        console.error("Database connection failed #1:", error);
      });

    connection.on("disconnected", () => {
      console.warn("Database connection lost. Reconnecting...");
    });
  } catch (error) {
    console.error("Failed to connect to the database #2:", error);
    process.exit(1);
  }
}
