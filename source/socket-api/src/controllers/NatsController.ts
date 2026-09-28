"use strict";
import { connect, JSONCodec } from "nats";
import { subjectHandlerMap } from "@/utils/commonUtils";

const server = process.env.SERVER;
const options = {
    reconnectTimeWait: 5 * 1000,
    servers: server,
};
const jc = JSONCodec();
let nc = null;

export class NatsController {
    public static async init() {
        try {
            nc = await connect(options);
            console.log(`NatsController ~ connected to ${nc.getServer()}`);
            console.log(`NatsController ~ Max Payload ${nc.info.max_payload}`);

            /**socketEvent */
            const socketEvent = nc.subscribe("socket.>");

            (async () => {
                for await (const msg of socketEvent) {
                    const subject = msg.subject;
                    let data: {
                        socketId: string;
                        room: string;
                        emitter: string;
                        payload: any;
                    };

                    try {
                        data = jc.decode(msg.data) as typeof data;
                    } catch (err) {
                        console.error("Invalid socket payload for subject", subject, err);
                        msg.respond(jc.encode({ error: true, message: "Invalid payload" }));
                        continue;
                    }

                    const handlerFn = subjectHandlerMap(subject);

                    if (typeof handlerFn === "function") {
                        try {
                            const { socketId, room, emitter, payload } = data;
                            const target = room || socketId || "unknown-target";

                            handlerFn(room || socketId, emitter, payload);

                            msg.respond(jc.encode({ error: false, message: "Handled" }));
                        } catch (err) {
                            console.error("Handler error for subject", subject, err);
                            msg.respond(
                                jc.encode({ error: true, message: "Handler failed" }),
                            );
                        }
                    } else {
                        console.warn(`No handler found for subject: ${subject}`);
                        msg.respond(jc.encode({ error: true, message: "Unknown subject" }));
                    }
                }
            })();
            /**socketEvent */

            nc.closed().then(async (err) => {
                nc = null;
                console.log(`connection closed ${err ? " with error: " + err.message : ""}`);
                await delay(5000);
                NatsController.init();
            });
        } catch (err) {
            console.error(`error connecting to ${JSON.stringify(options)}`);
            console.error(err?.message);
            nc = null;
            await delay(5000);
            NatsController.init();
        }
    }

    public static async subscribeEvent(subject, handlerFn) {
        if (!nc) return;
        const sub = nc.subscribe(subject);
        for await (const msg of sub) {
            const payload = JSON.parse(msg.data);
            await handlerFn(payload);
        }
    }

    public static async eslPublishConfernceEvents(event) {
        // console.log(event);
        if (nc) {
            nc.publish("callfsevents", jc.encode(event));
        }
    }

    public static async eslPublishCacheEvents(event) {
        // console.log("eslPublishCacheEvents===>", event);
        if (nc) {
            nc.publish("cacheevents", jc.encode(event));
        }
    }

    public static async eslPublishPresenceEvents(event) {
        // console.log(event);
        if (nc) {
            nc.publish("sip.domain.oncall.user", jc.encode(event));
        }
    }

    public static async publishZohoUserEvents(event) {
        // console.log(event);
        if (nc) {
            nc.publish("zoho.user.info", jc.encode(event));
        }
    }

    public static async publishAsrUpdateEvents(event) {
        // console.log(event);
        if (nc) {
            nc.publish("asr.update", jc.encode(event));
        }
    }

    public static async eslOriginateCallEvents(event) {
        // console.log(event);
        if (nc) {
            nc.publish("campaign", jc.encode(event));
        }
    }

    public static async publishZohoErrorEvents(event) {
        // console.log(event);
        if (nc) {
            nc.publish("sip.zoho.user.lookup", jc.encode(event));
        }
    }

    public static async eslTranscriptEvents(event) {
        // console.log("eslTranscriptEvents=>", event);
        if (nc) {
            nc.publish("transcript.request", jc.encode(event));
        }
    }

    public static async publishEvent(
        subject: string,
        data: any,
        timeout = 30000,
    ): Promise<any> {
        if (!nc) {
            console.error("NATS connection not initialized");
            return {
                status: 200,
                data: [],
            };
        }

        try {
            const msg = await nc.request(subject, jc.encode(data), {
                timeout,
            });

            const decodeData: any = jc.decode(msg.data);
            const result = decodeData.response || decodeData;

            return result;
        } catch (err) {
            console.error(`NATS request to ${subject} failed:`, err.message);
            return {
                status: 200,
                data: [],
            };
        }
    }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
