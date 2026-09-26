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
var __asyncValues = (this && this.__asyncValues) || function (o) {
    if (!Symbol.asyncIterator) throw new TypeError("Symbol.asyncIterator is not defined.");
    var m = o[Symbol.asyncIterator], i;
    return m ? m.call(o) : (o = typeof __values === "function" ? __values(o) : o[Symbol.iterator](), i = {}, verb("next"), verb("throw"), verb("return"), i[Symbol.asyncIterator] = function () { return this; }, i);
    function verb(n) { i[n] = o[n] && function (v) { return new Promise(function (resolve, reject) { v = o[n](v), settle(resolve, reject, v.done, v.value); }); }; }
    function settle(resolve, reject, d, v) { Promise.resolve(v).then(function(v) { resolve({ value: v, done: d }); }, reject); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NatsController = void 0;
const nats_1 = require("nats");
const commonUtils_1 = require("../utils/commonUtils");
const server = process.env.SERVER;
const options = {
    reconnectTimeWait: 5 * 1000,
    servers: server,
};
const jc = (0, nats_1.JSONCodec)();
let nc = null;
class NatsController {
    static init() {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                nc = yield (0, nats_1.connect)(options);
                console.log(`connected to ${nc.getServer()}`);
                /** mainEvent **/
                const mainEvent = nc.subscribe("main.>");
                (() => __awaiter(this, void 0, void 0, function* () {
                    var _a, e_1, _b, _c;
                    try {
                        for (var _d = true, mainEvent_1 = __asyncValues(mainEvent), mainEvent_1_1; mainEvent_1_1 = yield mainEvent_1.next(), _a = mainEvent_1_1.done, !_a; _d = true) {
                            _c = mainEvent_1_1.value;
                            _d = false;
                            const msg = _c;
                            const subject = msg.subject;
                            console.log("🚀 ~ NatsController ~ init ~ subject:", subject);
                            const decodeData = jc.decode(msg.data);
                            console.log("🚀 ~ NatsController ~ init ~ decodeData:", decodeData);
                            const data = (decodeData === null || decodeData === void 0 ? void 0 : decodeData.data) || decodeData;
                            console.log("🚀 ~ NatsController ~ init ~ data:", data);
                            const handlerFn = yield (0, commonUtils_1.subjectHandlerMap)(subject);
                            console.log("🚀 ~ NatsController ~ init ~ handlerFn:", handlerFn);
                            if (typeof handlerFn === "function") {
                                try {
                                    // const response = await handlerFn(data);
                                    const response = yield (() => __awaiter(this, void 0, void 0, function* () {
                                        if (!handlerFn.name) {
                                            let finalResponse;
                                            const fakeReq = { body: data };
                                            const fakeRes = {
                                                status: (code) => ({
                                                    send: (payload) => {
                                                        finalResponse = Object.assign({ status: code }, payload);
                                                        return finalResponse;
                                                    },
                                                }),
                                            };
                                            const result = yield handlerFn(fakeReq, fakeRes);
                                            return result !== null && result !== void 0 ? result : finalResponse;
                                        }
                                        else {
                                            try {
                                                const result = yield handlerFn(data);
                                                return { status: 200, success: true, data: { result } };
                                            }
                                            catch (error) {
                                                return {
                                                    status: error.status || 422,
                                                    success: false,
                                                    error: {
                                                        message: error.message || "Unexpected repository error",
                                                    },
                                                };
                                            }
                                        }
                                    }))();
                                    console.log("🚀 ~ NatsController ~ init ~ response:", response);
                                    if (response !== undefined) {
                                        msg.respond(jc.encode({ response }));
                                    }
                                    else {
                                        msg.respond(jc.encode({
                                            status: 422,
                                            success: false,
                                            error: {
                                                message: "Handler failed",
                                            },
                                        }));
                                    }
                                }
                                catch (err) {
                                    console.error("Handler error for subject", subject, err);
                                    msg.respond(jc.encode({
                                        status: 422,
                                        success: false,
                                        error: {
                                            message: "Handler failed",
                                        },
                                    }));
                                }
                            }
                            else {
                                console.warn(`No handler found for subject: ${subject}`);
                                msg.respond(jc.encode({
                                    status: 422,
                                    success: false,
                                    error: {
                                        message: "Unknown subject",
                                    },
                                }));
                            }
                        }
                    }
                    catch (e_1_1) { e_1 = { error: e_1_1 }; }
                    finally {
                        try {
                            if (!_d && !_a && (_b = mainEvent_1.return)) yield _b.call(mainEvent_1);
                        }
                        finally { if (e_1) throw e_1.error; }
                    }
                }))();
                /** mainEvent **/
                nc.closed().then((err) => __awaiter(this, void 0, void 0, function* () {
                    nc = null;
                    console.log(`🚀 ~ NatsController ~ init ~ err: connection closed ${err ? " with error: " + err.message : ""}`);
                    yield delay(5000);
                    NatsController.init();
                }));
            }
            catch (err) {
                console.log(` 🚀 ~ NatsController ~ init ~ err: error connecting to ${JSON.stringify(options)}`);
                console.log("🚀 ~ NatsController ~ init ~ err:", err === null || err === void 0 ? void 0 : err.message);
                nc = null;
                yield delay(5000);
                NatsController.init();
            }
        });
    }
    static publishEvent(subject_1, data_1) {
        return __awaiter(this, arguments, void 0, function* (subject, data, timeout = 2000) {
            if (!nc) {
                console.error("NATS connection not initialized");
                return {
                    status: 200,
                    data: [],
                };
            }
            try {
                const msg = yield nc.request(subject, jc.encode(data), {
                    timeout,
                });
                return jc.decode(msg.data);
            }
            catch (err) {
                console.error(`NATS request to ${subject} failed:`, err.message);
                return {
                    status: 200,
                    data: [],
                };
            }
        });
    }
}
exports.NatsController = NatsController;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
