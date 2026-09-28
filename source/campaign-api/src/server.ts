import DatabaseManager from "@/config/DatabaseManager";
import { App } from "./app";
import { stopWorkers } from "./queues/workers";
import { ApiRoute } from "./routes/api";

const app = new App([new ApiRoute()]);
process.on("SIGINT", async () => {
  console.log("🔻 SIGINT");
  await stopWorkers();
  await DatabaseManager.getInstance().closeAllConnections();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("🔻 SIGTERM");
  await stopWorkers();
  await DatabaseManager.getInstance().closeAllConnections();
  process.exit(0);
});

app.initialize().then(() => {
    app.listen();
});
