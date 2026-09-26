import cors from "cors";
import express from "express";
import helmet from "helmet";
import hpp from "hpp";
import { initializeDB } from "@/config/database";
import secret from "@/config/secret";
import logger from "@/middleware/Logger";
import { Routes } from "@/routes/interfaces/IRoutesInterface";
import { RedisService } from "@/services/RedisService";

export class App {
  public app: express.Express;
  public env: string;
  public port: string | number;

  constructor(routes: Routes[]) {
    this.app = express();
    this.env = secret.NODE_ENV || "development";
    this.port = secret.PORT || 3022;

    this.connectToDatabase();
    this.initMiddlewares();
    this.initRoutes(routes);
  }

  public listen() {
    this.app.listen(this.port, () => {
      console.log(`Express is listening at http://localhost:${this.port}`);
    });
  }

  private async connectToDatabase() {
    await initializeDB();
    await RedisService.initialize();
  }

  private initMiddlewares() {
    this.app.use(
      cors({
        origin: (origin, callback) => {
          if (!origin || secret.CORS_ALLOWED_ORIGINS.length === 0) {
            callback(null, true);
            return;
          }

          if (secret.CORS_ALLOWED_ORIGINS.includes(origin)) {
            callback(null, true);
            return;
          }

          callback(new Error("Not allowed by CORS"));
        },
      }),
    );
    this.app.use(hpp());
    this.app.use(helmet());
    this.app.use(express.json({ limit: "2mb" }));
    this.app.use(express.urlencoded({ extended: true }));
    this.app.use(logger);
  }

  private initRoutes(routes: Routes[]) {
    routes.forEach((route) => {
      this.app.use("/", route.router);
    });
  }
}
