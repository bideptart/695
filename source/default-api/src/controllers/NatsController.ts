"use strict";
import { connect, JSONCodec, NatsConnection } from "nats";
import { subjectHandlerMap } from "@/utils/commonUtils";

const server = process.env.SERVER;
const options = {
    reconnectTimeWait: 5 * 1000,
    servers: server,
};
const jc = JSONCodec();
let nc: NatsConnection | null = null;

export class NatsController {
    public static async init() {
        try {
            nc = await connect(options);
            console.log(`connected to ${nc.getServer()}`);

            /** mainEvent **/
            const mainEvent = nc.subscribe("main.>");

            (async () => {
                for await (const msg of mainEvent) {
                    const subject = msg.subject;
                    const decodeData: any = jc.decode(msg.data);
                    const data = decodeData?.data || decodeData;
                    const handlerFn = await subjectHandlerMap(subject);

                    if (typeof handlerFn === "function") {
                        try {
                            // const response = await handlerFn(data);
                            const response = await (async () => {
                                if (!handlerFn.name) {
                                    let finalResponse: any;

                                    const fakeReq: any = { body: data };
                                    const fakeRes: any = {
                                        status: (code: number) => ({
                                            send: (payload: any) => {
                                                finalResponse = { status: code, ...payload };
                                                return finalResponse;
                                            },
                                        }),
                                    };

                                    const result = await handlerFn(fakeReq, fakeRes);
                                    return result ?? finalResponse;
                                } else {
                                    try {
                                        const result = await handlerFn(data);
                                        return { status: 200, success: true, data: { result } };
                                    } catch (error: any) {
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
                            } else {
                                msg.respond(
                                    jc.encode({
                                        status: 422,
                                        success: false,
                                        error: {
                                            message: "Handler failed",
                                        },
                                    }),
                                );
                            }
                        } catch (err) {
                            console.error("Handler error for subject", subject, err);
                            msg.respond(
                                jc.encode({
                                    status: 422,
                                    success: false,
                                    error: {
                                        message: "Handler failed",
                                    },
                                }),
                            );
                        }
                    } else {
                        console.warn(`No handler found for subject: ${subject}`);
                        msg.respond(
                            jc.encode({
                                status: 422,
                                success: false,
                                error: {
                                    message: "Unknown subject",
                                },
                            }),
                        );
                    }
                }
            })();
            /** mainEvent **/

            nc.closed().then(async (err) => {
                nc = null;
                console.warn(`NatsController ~ init ~ err: connection closed ${err ? " with error: " + err.message : ""}`);
                await delay(5000);
                NatsController.init();
            });
        } catch (err: any) {
            console.error(`NatsController ~ init ~ err: error connecting to ${JSON.stringify(options)}`);
            console.error("NatsController ~ init ~ err:", err?.message)
            nc = null;
            await delay(5000);
            NatsController.init();
        }
    }

    public static async publishEvent(
        subject: string,
        data: any,
        timeout = 2000,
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

            return jc.decode(msg.data);
        } catch (err: any) {
            console.error(`NATS request to ${subject} failed:`, err.message);
            return {
                status: 200,
                data: [],
            };
        }
    }
}

const delay = (ms: number | undefined) => new Promise((resolve) => setTimeout(resolve, ms));
