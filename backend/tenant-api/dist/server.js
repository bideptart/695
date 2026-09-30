"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const app_1 = require("./app");
const api_1 = require("./routers/api");
const app = new app_1.App([new api_1.ApiRoute()]);
app.listen();
//# sourceMappingURL=server.js.map