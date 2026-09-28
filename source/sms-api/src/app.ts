import express from "express";
import helmet from "helmet";
import hpp from "hpp";
import cors from "cors";
import cron from "node-cron";
import secret from "./config/secret";
import logger from "./middleware/Logger";
import { Routes } from "./routes/interfaces/IRoutesInterface";
import { connect, set } from "mongoose";
import { sequelize } from "./config/database_sql";

export class App {
    public app: express.Express;
    public env: string;
    public port: string | number;

    constructor(routes: Routes[]) {
        this.app = express();
        this.env = secret.NODE_ENV || "development";
        this.port = secret.PORT || 3004;

        this.connectToSqlDatabase();
        this.connectToDatabase();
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

    private async connectToDatabase() {
        if (this.env !== 'production') {
            set('strictQuery', false); // for remove the warning
        }

        try {
            const dbConnection = {
                url: secret.DB_CONNECTION_STR,
                options: {
                    dbName: secret.DB_NAME,
                    // useNewUrlParser: true,
                    // useUnifiedTopology: true,
                },
            };

            await connect(dbConnection.url, dbConnection.options);
            console.log('MONGO-DB connected');
        } catch (err) {
            console.log('DB connection failed');
        }
    }

    private async connectToSqlDatabase() {
        sequelize.authenticate().then(() => console.log("SQL-DB connected!")).catch((err) => console.error("Unable to connect to the sql database:", err));
    }

    private async initMiddlewares() {
        const allowedOrigins = [
            "http://localhost:3000",
            "https://ucaas.mycountrymobile.com",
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
        this.app.use(hpp());
        this.app.use(helmet());
        this.app.use(express.json());
        this.app.use(express.urlencoded({ extended: true }));
        this.app.use(express.static("public"));
        this.app.use(logger);
    }

    private initRoutes(routes: Routes[]) {
        routes.forEach((route) => {
            this.app.use("/", route.router);
        });
    }
}
