import express from "express";
import helmet from "helmet";
import hpp from "hpp";
import cors from "cors";
import cron from "node-cron";
import secret from "./config/secret";
import logger, { bodyParserErrorLogger } from "./middleware/Logger";
import InternalServerCall from "./middleware/InternalServerCall";
import { Routes } from "./routes/interfaces/IRoutesInterface";
import DatabaseManager from "./config/DatabaseManager";
import { NatsController } from "./controllers/NatsController";
import { startWorkerProcess } from "./queues/workers/startWorkerProcess";

export class App {
    public app: express.Express;
    public env: string;
    public port: string | number;

    constructor(routes: Routes[]) {
        this.app = express();
        this.env = secret.NODE_ENV || "development";
        this.port = secret.PORT || 3004;

        this.initializeNats();
        this.connectToDatabase();
        this.initMiddlewares();
        this.initRoutes(routes);
        this.initialize()
    }

    public listen() {
        this.app.listen(this.port, () => {
            return console.log(
                `Express is listening at http://localhost:${this.port}`,
            );
        });
    }

    private async connectToDatabase() {
        await DatabaseManager.getInstance().connectDB();
    }

    private async initializeNats() {
        if (!secret.NATS_ENABLED) {
            console.log("NATS is disabled. Campaign subscriber not started.");
            return;
        }

        if (secret.NODE_ENV === "development" || secret.NODE_ENV === "production") {
            console.log("===>NatsController (Start)<===");
            await NatsController.startCampaignSubscriber();
            console.log("===>NatsController (End)<===");
        }
    }

    private async initMiddlewares() {
        this.app.use(cors());
        this.app.use(hpp());
        this.app.use(helmet());
        this.app.use(express.json({ limit: "50mb" }));
        this.app.use(express.urlencoded({ extended: true, limit: "5mb" }));
        this.app.use(bodyParserErrorLogger);
        this.app.use(express.static("public"));
        this.app.use(logger);
        this.app.use(InternalServerCall as any);
    }

    private initRoutes(routes: Routes[]) {
        routes.forEach((route) => {
            this.app.use("/", route.router);
        });
    }


    public async initialize() {
        try {
            if (secret.REDIS_ENABLED) {
                startWorkerProcess("queues/workers/index");
            } else {
                console.log("Redis is disabled. Worker process not started.");
            }

        } catch (error) {
            console.error("Startup failed:", error);
            process.exit(1);
        }

    }
}
