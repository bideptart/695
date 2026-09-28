import express from "express";
import helmet from "helmet";
import hpp from "hpp";
import cors from "cors";
import secret from "./config/secret";
import { Routes } from "./routes/interfaces/IRoutesInterface";
import { connect, set } from "mongoose";
// import dns from "dns";
import { ResponseModel } from "./base/ResponseModel";

export class App {
    public app: express.Express;
    public env: string;
    public port: string | number;

    constructor(routes: Routes[]) {
        this.app = express();
        this.env = secret.NODE_ENV || "development";
        this.port = secret.PORT || 3007;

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
            // dns.setServers(["1.1.1.1", "8.8.8.8"]); 

            const dbConnection = {
                url: secret.DB_CONNECTION_STR,
                options: {
                    dbName: secret.DB_NAME,
                    // useNewUrlParser: true,
                    // useUnifiedTopology: true,
                },
            };

            await connect(dbConnection.url!, dbConnection.options);
            console.log('Connected to database');
        } catch (err: any) {
            console.log(err.message, 'DB connection failed');
        }
    }

    private async initMiddlewares() {
        const allowedOrigins = [
            "http://localhost:3000",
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
        //this.app.use("/logs", express.static(path.join(__dirname, "../logs")));
    }

    private initRoutes(routes: Routes[]) {
        routes.forEach((route) => {
            this.app.use("/", route.router);
        });

        this.app.use((req, res) => {
            console.warn("[UNMATCHED_ROUTE]", {
                method: req.method,
                url: req.originalUrl,
                ip: req.ip,
                origin: req.headers.origin || "",
                userAgent: req.headers["user-agent"] || "",
            });

            return res.status(404).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: "API route not found.",
                    },
                }),
            );
        });
    }
}
