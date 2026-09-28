import express from "express";
import http from "http";
import cors from "cors";
import hpp from "hpp";
import helmet from "helmet";
import { connect, ConnectOptions, set } from "mongoose";
import secret from "./config/secret";
import { dbConnection } from "./config/database";
import logger from "./middleware/Logger";
import { NatsController } from "./controllers/NatsController";
import { ApiErrors } from "./constants/ApiErrors";
import { AuthController } from "./controllers/AuthController";
import { AuthRepository } from "./repositories/AuthRepository";
import { sequelize } from "./config/database_sequelize";

const auth = new AuthController();

const app = express();
const router = express.Router({ strict: true });
let httpsServer: any;

/* Middleware (Start) */
const allowedOrigins = [
  "https://api-qa.mycountrymobile.com",
  "https://qa.mycountrymobile.com",
  "https://ucaas-api.mycountrymobile.com",
  "https://ucaas.mycountrymobile.com",
  "http://localhost:3000",
  "http://localhost:5173",
];

app.use(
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

app.use(hpp());
app.use(helmet());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));
app.use(logger);
app.set("trust proxy", 1);
/* Middleware (End) */

/* Server Initialization (Start) */
httpsServer = http.createServer(app);
/* Server Initialization (End) */

router.post("/api/v1/user-activity-list", auth.userActivityList);

// Test connection to database
sequelize
  .authenticate()
  .then(() => console.log("Sequelize database connected!"))
  .catch((err) => console.error("Unable to connect to the database:", err));

(async () => {
  if (secret.NODE_ENV !== "production") {
    set("strictQuery", false); // for remove the warning
  }

  if (secret.NODE_ENV === "development" || secret.NODE_ENV === "production") {
    console.log("===>NatsController (Start)<===");
    await NatsController.init();
    console.log("===>NatsController (End)<===");
  }

  try {
    if (!dbConnection.url) {
      throw new Error("DB_CONNECTION_STR is required");
    }
    await connect(dbConnection.url, dbConnection.options as ConnectOptions);
    console.log("DB connected");
  } catch (err: any) {
    console.error("DB connection failed");
    console.error(`${err?.message}`);
  }

  httpsServer.listen(secret.PORT, async () => {
    await AuthRepository.handleQueueTask();
    console.log(`PROXY localhost:${secret.PORT}`);
  });
})();

app.use(router);

app.use("*", (req, res) => {
  req;
  res.status(200).json({ msg: `Websocket connected. ${ApiErrors?.NotFound?.message}` });
});

console.log(`===>NODE_ENV -->${secret.NODE_ENV}<-- (Start)<===`);
