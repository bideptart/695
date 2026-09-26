"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.App = void 0;
const express_1 = __importDefault(require("express"));
const helmet_1 = __importDefault(require("helmet"));
const hpp_1 = __importDefault(require("hpp"));
const cors_1 = __importDefault(require("cors"));
const Logger_1 = __importDefault(require("./middlewares/Logger"));
class App {
    constructor(routes) {
        this.app = (0, express_1.default)();
        this.env = process.env.NODE_ENV || "development";
        this.port = process.env.APP_PORT || 3001;
        // this.connection();
        this.initMiddlewares();
        this.initRoutes(routes);
    }
    listen() {
        this.app.listen(this.port, () => {
            return console.log(`Express is listening at http://localhost:${this.port}`);
        });
    }
    async initMiddlewares() {
        this.app.use((0, cors_1.default)());
        this.app.use((0, hpp_1.default)());
        this.app.use((0, helmet_1.default)());
        this.app.use(express_1.default.json({ limit: "50mb" }));
        this.app.use(express_1.default.urlencoded({ limit: "50mb", extended: true }));
        this.app.use(express_1.default.static("public"));
        this.app.use(Logger_1.default);
    }
    initRoutes(routes) {
        routes.forEach((route) => {
            this.app.use("/", route.router);
        });
    }
}
exports.App = App;
//# sourceMappingURL=app.js.map