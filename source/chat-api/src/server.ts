import { App } from "./app";
import { ApiRoute } from "./routes/api";

(async () => {
    const app = new App();
    await app.init([new ApiRoute()]);
    app.listen();
})();