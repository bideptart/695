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
let connectPromise: Promise<any> | null = null;
let campaignSubscriberStarted = false;

export class NatsController {

    public static async getConnection() {
        if (!nc) {
            return await this.connect();
        }

        return nc;
    }

    public static async connect() {
        if (nc) return nc;
        if (connectPromise) return connectPromise;

        connectPromise = connect(options)
            .then((connection) => {
                nc = connection;
                connectPromise = null;

                console.log(`connected to ${nc.getServer()}`);

                nc.closed().then((err) => {
                    nc = null;
                    console.log(`NATS closed${err ? ": " + err.message : ""}`);
                });

                return nc;
            })
            .catch((err) => {
                connectPromise = null;
                nc = null;
                throw err;
            });

        return connectPromise;
    }

    public static async startCampaignSubscriber() {
        const connection = await this.getConnection();

        if (campaignSubscriberStarted) return;
        campaignSubscriberStarted = true;

        const campaignEvent = connection.subscribe("campaign.>");

        (async () => {
            for await (const msg of campaignEvent) {
                const subject = msg.subject;
                const decodeData: any = jc.decode(msg.data);
                const data = decodeData?.data;
                console.log("Received campaignEvent request:", subject, data);

                const handlerFn = await subjectHandlerMap(subject);
                console.log("NatsController ~ init ~ handlerFn:", handlerFn);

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
                                } catch (error) {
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

                        console.log("NatsController ~ init ~ response:", response);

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
                                })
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
                            })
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
                        })
                    );
                }
            }
        })();
    }


    public static async publishEvent(
        subject: string,
        data: any,
        timeout = 2000
    ) {
        try {
            const connection = await this.getConnection();

            connection.publish(subject, jc.encode(data));
            await connection.flush();

            return {
                status: 200,
                success: true,
            };
        } catch (err) {
            console.error(`NATS publish to ${subject} failed:`, err);

            return {
                status: 200,
                success: false,
                data: [],
            };
        }
    }

    public static async requestEvent(
        subject: string,
        data: any,
        timeout = 2000
    ) {
        try {
            const connection = await this.getConnection();

            const msg = await connection.request(subject, jc.encode(data), {
                timeout,
            });

            return jc.decode(msg.data);
        } catch (err) {
            console.error(`NATS request to ${subject} failed:`, err?.message);

            return {
                status: 200,
                success: false,
                data: [],
            };
        }
    }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
