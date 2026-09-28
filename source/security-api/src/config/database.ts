import { connect, connection, set } from "mongoose";
import secret from "./secret";

export async function initializeDB(): Promise<void> {
  try {
    if (secret.NODE_ENV !== "production") {
      set("strictQuery", false);
    }

    await connect(String(secret.DB_CONNECTION_STR), {
      dbName: secret.DB_NAME,
    });

    console.info("MONGO-DB connected");

    connection.on("disconnected", () => {
      console.warn("Database connection lost");
    });
  } catch (error) {
    console.error("Failed to connect to the database:", error);
    process.exit(1);
  }
}
