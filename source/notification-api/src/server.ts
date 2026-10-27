/*MCM_NOTIFY_LOG_REDACT_V1 console output (pm2 out / error logs) is redacted the same way */
require("@/helpers/McmNotifyLogRedactV1").installConsole();
import { App } from "./app";
import { ApiRoute } from "./routes/api";

const app = new App([new ApiRoute()]);

app.listen();
