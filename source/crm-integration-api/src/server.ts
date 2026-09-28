import { App } from "./app";
import { ApiRoute } from "./routes/api";
import { startSalesforcePollingJob } from "./cron/SalesforcePollingJob";

const app = new App([new ApiRoute()]);

app.listen();
startSalesforcePollingJob();
