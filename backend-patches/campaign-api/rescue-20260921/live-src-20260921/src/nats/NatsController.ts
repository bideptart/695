{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.NatsController = void 0;
const nats_1 = __webpack_require__(/*! nats */ "nats");
const secret_1 = __importDefault(__webpack_require__(/*! ../../src/config/secret */ "./src/config/secret.ts"));
const natsEventHandler_1 = __webpack_require__(/*! ./natsEventHandler */ "./src/nats/natsEventHandler.ts");
const server = secret_1.default.NATS_SERVER;
console.log("NATS server:", server);
const options = {
    reconnectTimeWait: 5 * 1000,
    servers: server,
};
const jc = (0, nats_1.JSONCodec)();
let nc = null;
let js = null;
let jsm = null;
class NatsController {
    static async init(subscribeToEvents = true) {
        try {
            nc = await (0, nats_1.connect)(options);
            this.reattachRawSubscriptions();
            if (subscribeToEvents) {
                /**chatEvent */
                const campaignEvent = nc.subscribe("callcampaign.>");
                (async () => {
                    for await (const msg of campaignEvent) {
                        const subject = msg.subject;
                        const decodeData = jc.decode(msg.data);
                        const data = decodeData?.doc || decodeData?.body || decodeData;
                        const handlerFn = natsEventHandler_1.NatsEventUtils.natsEventHandlerMap(subject);
                        if (typeof handlerFn === "function") {
                            try {
                                const response = await (async () => {
                                    const usesExpressArgs = handlerFn.length >= 2;
                                    if (usesExpressArgs) {
                                        let finalResponse;
                                        const fakeReq = { body: data };
                                        const fakeRes = {
                                            status: (code) => ({
                                                send: (payload) => {
                                                    finalResponse = { status: code, ...payload };
                                                    return finalResponse;
                                                },
                                            }),
                                        };
                                        const result = await handlerFn(fakeReq, fakeRes);
                                        return result ?? finalResponse;
                                    }
                                    else {
                                        try {
                                            const result = await handlerFn(data);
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
                                })();
                                if (response !== undefined) {
                                    msg.respond(jc.encode({ response }));
                                }
                                else {
                                    msg.respond(jc.encode({
                                        status: 422,
                                        success: false,
                                        error: {
                                            message: "Handler failed: " + subject,
                                        },
                                    }));
                                }
                            }
                            catch (err) {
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
                })();
                /**chatEvent */
            }
            nc.closed().then(async (err) => {
                nc = null;
                console.log(`connection closed ${err ? " with error: " + err.message : ""}`);
                await delay(5000);
                NatsController.init(subscribeToEvents);
            });
        }
        catch (err) {
            console.log(`error connecting to ${JSON.stringify(options)}`);
            console.log(err?.message);
            nc = null;
            await delay(5000);
            NatsController.init(subscribeToEvents);
        }
    }
    // Publish event safely
    /** Fire-and-forget publish: no reply is waited for, so it never blocks a tick. */
    static publish(subject, data) {
        if (!nc) {
            console.error("NATS connection not initialized");
            return;
        }
        try {
            nc.publish(subject, jc.encode(data ?? {}));
        }
        catch (err) {
            console.error(`NATS publish failed for ${subject}:`, err?.message || err);
        }
    }
    /**
     * Subscribe to a subject (wildcards allowed) and hand every message to the
     * handler. Re-subscribes after a reconnect, because init() replaces the
     * connection object.
     */
    static rawSubscriptions = [];
    static async subscribe(subject, handler) {
        if (!this.rawSubscriptions.some((entry) => entry.subject === subject && entry.handler === handler)) {
            this.rawSubscriptions.push({ subject, handler });
        }
        this.attachRawSubscription(subject, handler);
    }
    static attachRawSubscription(subject, handler) {
        if (!nc)
            return;
        const subscription = nc.subscribe(subject);
        (async () => {
            for await (const msg of subscription) {
                let decoded = null;
                try {
                    decoded = jc.decode(msg.data);
                }
                catch {
                    continue;
                }
                try {
                    handler(msg.subject, decoded);
                }
                catch (err) {
                    console.error(`NATS handler for ${subject} failed:`, err?.message || err);
                }
            }
        })();
    }
    static reattachRawSubscriptions() {
        for (const entry of this.rawSubscriptions) {
            this.attachRawSubscription(entry.subject, entry.handler);
        }
    }
    static async publishEvent(subject, data, timeout = 30000) {
        if (!nc) {
            console.error("NATS connection not initialized");
            return { status: 200, data: [] };
        }
        try {
            const payload = data ?? {};
            const msg = await nc.request(subject, jc.encode(payload), { timeout });
            return jc.decode(msg.data);
        }
        catch (err) {
            return { status: 200, data: [] };
        }
    }
    // Initialize JetStream safely
    static async initJetStream() {
        if (!nc)
            return;
        try {
            js = nc.jetstream();
            jsm = await nc.jetstreamManager();
            // Create notifications stream if it doesn't exist
            try {
                await jsm.streams.info("NOTIFICATIONS");
            }
            catch {
                await jsm.streams.add({
                    name: "NOTIFICATIONS",
                    subjects: ["notification.send"],
                    retention: nats_1.RetentionPolicy.Limits,
                    storage: nats_1.StorageType.File,
                    max_msgs: -1,
                });
            }
            console.log("JetStream initialized");
        }
        catch (err) {
            console.error("Failed to initialize JetStream:", err.message);
        }
    }
    // Publish to JetStream
    static async publishNotificationEvent(data) {
        if (!js) {
            console.error("JetStream not initialized");
            return;
        }
        try {
            await js.publish("notification.send", jc.encode(data ?? {}));
        }
        catch (err) {
            console.error("JetStream publish failed:", err.message);
        }
    }
}
exports.NatsController = NatsController;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/nats/NatsController.ts?
}