import { globalErrorHandler } from "@/middleware/error.middleware";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import hpp from "hpp";
import DatabaseManager from "./config/DatabaseManager";
import secret from "./config/secret";
import logger from "./middleware/Logger";
import { NatsController } from "./nats/NatsController";
import { Routes } from "./routes/interfaces/IRoutesInterface";
import { startWorkers } from "./queues/workers";
import { DialerEngine } from "./services/dialer/DialerEngine";

export class App {
  public app: express.Express;
  public env: string;
  public port: string | number;

  constructor(routes: Routes[]) {
    this.app = express();
    this.env = secret.NODE_ENV || "development";
    this.port = secret.PORT || 3004;
    this.initMiddlewares();
    this.initRoutes(routes);
    this.initErrorHandling();
  }

  public listen() {
    this.app.listen(this.port, () => {
      return console.log(`Express is listening at http://localhost:${this.port}`);
    });
  }

  private async initMiddlewares() {
    const allowedOrigins = ["http://localhost:3000"];

    this.app.use(
      cors({
        origin: function (origin, callback) {
          if (!origin || allowedOrigins.indexOf(origin) !== -1) {
            callback(null, true);
          } else {
            callback(new Error("Not allowed by CORS"));
          }
        },
      }),
    );
    this.app.use(hpp());
    this.app.use(helmet());
    this.app.use(express.json({ limit: "50mb" }));
    this.app.use(express.urlencoded({ extended: true, limit: "50mb" }));
    this.app.use(express.static("public"));
    this.app.use(logger);
  }

  private async initializeNats() {
    // if (secret.NODE_ENV === "production") {
    console.log("===>NatsController (Start)<===");
    await NatsController.init();
    console.log("===>NatsController (End)<===");
    // }
  }

  private initRoutes(routes: Routes[]) {
    routes.forEach((route) => {
      this.app.use("/", route.router);
    });
  }

  private initErrorHandling() {
    this.app.use(globalErrorHandler);
  }

  public async initialize() {
    try {
      // 1. Connect DB first (The Pinned Main DB in LRU)
      await DatabaseManager.getInstance().getMainDB();
      console.log("Database initialized successfully");

      // 2. Connect NATS before HTTP routes or queue workers publish events
      await this.initializeNats();

      // 3. Start workers in this same process
      if (secret.REDIS_ENABLED) {
        await startWorkers();
      } else {
        console.log("Skipping worker startup because REDIS_ENABLED=false");
      }

      // 4. The outbound dialer: paces and places campaign calls, keeps the live board.
      await DialerEngine.start();
    } catch (error) {
      console.error("Startup failed:", error);
      process.exit(1);
    }
  }
}
