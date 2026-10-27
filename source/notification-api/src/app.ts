import express from "express";
import helmet from "helmet";
import hpp from "hpp";
import cors from "cors";
import secret from "./config/secret";
import logger from "./middleware/Logger";
import InternalServerCall from "./middleware/InternalServerCall";
import { Routes } from "./routes/interfaces/IRoutesInterface";

export class App {
    public app: express.Express;
    public env: string;
    public port: string | number;

    constructor(routes: Routes[]) {
        this.app = express();
        this.env = secret.NODE_ENV || "development";
        this.port = secret.PORT || 3013;

        this.initMiddlewares();
        this.initRoutes(routes);
    }

    public listen() {
        this.app.listen(this.port, () => {
            return console.log(
                `Express is listening at http://localhost:${this.port}`
            );
        });
    }

    private async initMiddlewares() {
        this.app.use(cors());
        this.app.use(hpp());
        this.app.use(helmet());
        this.app.use(express.json());
        this.app.use(express.urlencoded({ extended: true }));
        this.app.use(require("@/helpers/McmPublicGuardV1").guard(express.static("public"))); /*MCM_NOTIFY_PUBLIC_GUARD_V1 public/ hands out plain web assets only; the original mount below is switched off:*/ if (false)        this.app.use(express.static("public"));
        this.app.use(logger);
        this.app.use(InternalServerCall as any);
    }

    private initRoutes(routes: Routes[]) {
        routes.forEach((route) => {
            this.app.use("/", route.router);
        });
    }
}
