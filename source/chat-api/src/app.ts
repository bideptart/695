import express from "express";
import helmet from "helmet";
import hpp from "hpp";
import cors from "cors";
import secret from "./config/secret";
import logger from "./middleware/Logger";
import { Routes } from "./routes/interfaces/IRoutesInterface";
import path from "path";
import { initializeDB } from "./config/database";
import "@/models";
import { NatsController } from "./controllers/NatsController";
import { InputSanitizer } from "./middleware/InputSanitizer";
import { ChatRepository } from "./repositories/ChatRepository";

export class App {
  public app: express.Express;
  public env: string;
  public port: string | number;

  constructor() {
    this.app = express();
    this.env = secret.NODE_ENV || "development";
    this.port = secret.PORT || 3009;
  }

  public async init(routes: Routes[]) {
    this.initNats();
    await this.connectToDatabase();
    this.initMiddlewares();
    this.initRoutes(routes);
    this.initializeCron();
  }

  public listen() {
    this.app.listen(this.port, () => {
      return console.log(`Express is listening at http://localhost:${this.port}`);
    });
  }

  private async initNats() {
    //     console.log("App ~ initNats ~ initNats:");
    if (secret.NODE_ENV === "development" || secret.NODE_ENV === "production") {
      await NatsController.init();
    }
  }

  private async connectToDatabase() {
    try {
      await initializeDB();
    } catch (err) {
      console.error(`DB connection failed: ${err}`);
    }
  }

  private async initMiddlewares() {
    const allowedOrigins = [
      "https://api-qa.mycountrymobile.com",
      "https://qa.mycountrymobile.com",
      "https://ucaas-api.mycountrymobile.com",
      "https://ucaas.mycountrymobile.com",
      "http://localhost:3000",
      "http://localhost:5173",
    ];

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
    this.app.use(express.static("public"));
    this.app.use(express.static(path.join(__dirname, "..", "resources")));
    this.app.use(hpp());
    this.app.use(helmet());
    this.app.use(express.json({ limit: "50mb" }));
    this.app.use(express.urlencoded({ extended: true }));

    // Security middleware - validate FIRST (before sanitization) to catch threats
    // Then sanitize to clean the input
    this.app.use(InputSanitizer.validateSecurity());
    this.app.use(InputSanitizer.sanitize());

    this.app.use(logger);
  }

  private initRoutes(routes: Routes[]) {
    routes.forEach((route) => {
      this.app.use("/", route.router);
    });
  }

  private initializeCron() {
    if (secret.NODE_ENV === "development" || secret.NODE_ENV === "production") {
      ChatRepository.initializePendingBotRequestWorker();
    }
  }
}
