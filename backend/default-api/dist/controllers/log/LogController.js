"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("../BaseController"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const request_1 = require("../../utils/request");
const dotenv = require("dotenv");
const logsFolder = path_1.default.join(__dirname, '../../../logs');
dotenv.config();
class LogController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    list(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const securityCode = request.query.securityCode;
                const expectedSecurityCode = String(process.env.LOG_SECURE_CODE || "").trim();
                if (!securityCode) {
                    return response.status(422).send('Kindly provide Security code!!');
                }
                else if (!expectedSecurityCode || securityCode !== expectedSecurityCode) {
                    return response.status(422).send('You are not authorized to access this resource');
                }
                fs_1.default.readdir(logsFolder, (err, files) => {
                    if (err) {
                        return response.status(500).send('Error reading the logs folder');
                    }
                    const logFiles = files.filter(file => file.endsWith('.log'));
                    response.json(logFiles);
                });
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "Card retrieving error");
            }
        });
    }
    fileDetail(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const securityCode = request.query.securityCode;
                const expectedSecurityCode = String(process.env.LOG_SECURE_CODE || "").trim();
                if (!securityCode) {
                    return response.status(422).send('Kindly provide Security code!!');
                }
                else if (!expectedSecurityCode || securityCode !== expectedSecurityCode) {
                    return response.status(422).send('You are not authorized to access this resource');
                }
                const filePath = path_1.default.join(logsFolder, (0, request_1.getString)(request.params.filename));
                fs_1.default.readFile(filePath, 'utf8', (err, data) => {
                    if (err) {
                        return response.status(500).send('Error reading the log file');
                    }
                    response.send(data);
                });
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message || "Card retrieving error");
            }
        });
    }
    view(request, response) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const securityCode = request.query.securityCode;
                const expectedSecurityCode = String(process.env.LOG_SECURE_CODE || "").trim();
                if (!securityCode) {
                    return response.status(422).send('Kindly provide Security code!!');
                }
                else if (!expectedSecurityCode || securityCode !== expectedSecurityCode) {
                    return response.status(422).send('You are not authorized to access this resource');
                }
                const tablePath = path_1.default.resolve(__dirname, '../../resources/log_index.html');
                response.sendFile(tablePath);
            }
            catch (error) {
                return _super.sendError.call(this, response, error.message);
            }
        });
    }
}
exports.default = LogController;
