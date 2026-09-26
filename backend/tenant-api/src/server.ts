import { App } from "./app";
import { ApiRoute } from "./routers/api";

const app = new App([new ApiRoute()]);

app.listen();
