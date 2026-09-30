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
require("dotenv").config();
const axios_1 = __importDefault(require("axios"));
const mediaHelper_1 = require("../../helpers/mediaHelper");
const BaseController_1 = __importDefault(require("../BaseController"));
const request_1 = require("../../utils/request");
class MediaControllerOld extends BaseController_1.default {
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
    preAssignedUrlWasabi(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, type, contentType, filename } = req.body;
            let _response = yield (0, mediaHelper_1.sendPreAssignedUrl)({ uuid, type, contentType, filename });
            return _super.sendSuccess.call(this, res, "Pre-signed URL", { url: _response.url, uuid, type, contentType, filename: _response.filename });
        });
    }
    ;
    download(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, type, filename } = (0, request_1.getParams)(req.params);
            let _response = yield (0, mediaHelper_1.mediaUrl)({ uuid, type, filename });
            const response = yield axios_1.default.get(_response.url, { responseType: "arraybuffer" });
            // Set the response headers
            res.setHeader("Content-Type", _response.contentType);
            res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
            // Send the file content
            res.send(response.data);
        });
    }
    ;
}
exports.default = MediaControllerOld;
