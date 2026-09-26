import express from "express";
import helmet from "helmet";
import hpp from "hpp";
import cors from "cors";
import logger from "./middlewares/Logger";
import { Routes } from "./interfaces/RoutesInterface";

export class App {
    public app: express.Express;
    public env: string;
    public port: string | number;

    constructor(routes: Routes[]) {
        this.app = express();
        this.env = process.env.NODE_ENV || "development";
        this.port = process.env.APP_PORT || 3001;

        // this.connection();
        this.initMiddlewares();
        this.initRoutes(routes);
    }

    public listen() {
        this.app.listen(this.port, () => {
            return console.log(
                `Express is listening at http://localhost:${this.port}`,
            );
        });
    }

    private async initMiddlewares() {
        this.app.use(cors());
        this.app.use(hpp());
        this.app.use(helmet());
        this.app.use(express.json({ limit: "50mb" }));
        this.app.use(express.urlencoded({ limit: "50mb", extended: true }));
        this.app.use(express.static("public"));
        this.app.use(logger);
    }

    private initRoutes(routes: Routes[]) {
        routes.forEach((route) => {
            this.app.use("/", route.router);
        });
    }
}
