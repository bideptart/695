"use strict";
import {
  connect,
  JSONCodec,
  NatsConnection,
  JetStreamClient,
  JetStreamManager,
  RetentionPolicy,
  StorageType,
} from "nats";
import secret from "../../src/config/secret";
import { NatsEventUtils } from "./natsEventHandler";

const server = secret.NATS_SERVER;
console.log("NATS server:", server);

const options = {
  reconnectTimeWait: 5 * 1000,
  servers: server,
};

const jc = JSONCodec();
let nc: NatsConnection | null = null;
let js: JetStreamClient | null = null;
let jsm: JetStreamManager | null = null;

export class NatsController {
  // public static async init() {
  //   try {
  //     nc = await connect(options);
  //     console.log(`connected to ${nc.getServer()}`);

  //     // Subscribe to all events
  //     const events = nc.subscribe("campaign.rpc.>");

  //     // Initialize JetStream (optional, for your new queue)
  //     await this.initJetStream();

  //     (async () => {
  //       for await (const msg of events) {
  //         const subject = msg.subject;
  //         if (subject.startsWith("$JS.")) continue
  //         let decodeData: any = null;

  //         //Safe JSON decoding
  //         try {
  //           decodeData = jc.decode(msg.data);
  //         } catch (err: any) {
  //           console.error(`Failed to decode message for ${subject}:`, err.message);
  //           // Respond with error and skip
  //           msg.respond(
  //             jc.encode({
  //               status: 422,
  //               success: false,
  //               error: { message: "Bad JSON received" },
  //             })
  //           );
  //           continue;
  //         }

  //         const data = decodeData?.data || decodeData;
  //         console.log("Received userEvent request:", subject, data);

  //         const handlerFn = NatsEventUtils.natsEventHandlerMap(subject);

  //         if (typeof handlerFn === "function") {
  //           try {
  //             let response: any;

  //             if (!handlerFn.name) {
  //               // Old style handler (Request/Response)
  //               let finalResponse: any;
  //               const fakeReq: any = { body: data };
  //               const fakeRes: any = {
  //                 status: (code: number) => ({
  //                   send: (payload: any) => {
  //                     finalResponse = { status: code, ...payload };
  //                     return finalResponse;
  //                   },
  //                 }),
  //               };
  //               response = await handlerFn(fakeReq, fakeRes) ?? finalResponse;
  //             } else {
  //               // Function accepts data directly
  //               try {
  //                 const result = await handlerFn(data);
  //                 response = { status: 200, success: true, data: { result } };
  //               } catch (error: any) {
  //                 response = {
  //                   status: error.status || 422,
  //                   success: false,
  //                   error: {
  //                     message: error.message || "Unexpected repository error",
  //                   },
  //                 };
  //               }
  //             }

  //             // Respond back
  //             msg.respond(jc.encode({ response }));

  //           } catch (err) {
  //             console.error("Handler execution failed:", subject, err);
  //             msg.respond(
  //               jc.encode({
  //                 status: 422,
  //                 success: false,
  //                 error: { message: "Handler failed" },
  //               })
  //             );
  //           }
  //         } else {
  //           console.warn(`No handler found for subject: ${subject}`);
  //           msg.respond(
  //             jc.encode({
  //               status: 422,
  //               success: false,
  //               error: { message: "Unknown subject" },
  //             })
  //           );
  //         }
  //       }
  //     })();

  //     // Reconnect logic
  //     nc.closed().then(async (err) => {
  //       nc = null;
  //       console.log(`connection closed${err ? " with error: " + err.message : ""}`);
  //       await delay(5000);
  //       NatsController.init();
  //     });

  //   } catch (err: any) {
  //     console.error("Failed to connect to NATS:", err.message);
  //     nc = null;
  //     await delay(5000);
  //     NatsController.init();
  //   }
  // }

  public static async init(subscribeToEvents = true) {
    try {
      nc = await connect(options);
      this.reattachRawSubscriptions();

      if (subscribeToEvents) {
        /**chatEvent */
        const campaignEvent = nc.subscribe("callcampaign.>");

        (async () => {
          for await (const msg of campaignEvent) {
            const subject = msg.subject;
            const decodeData: any = jc.decode(msg.data);
            const data = decodeData?.doc || decodeData?.body || decodeData;

            const handlerFn = NatsEventUtils.natsEventHandlerMap(subject);
            if (typeof handlerFn === "function") {
              try {
                const response = await (async () => {
                  const usesExpressArgs = handlerFn.length >= 2;

                  if (usesExpressArgs) {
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
                        message: "Handler failed: " + subject,
                      },
                    }),
                  );
                }
              } catch (err: any) {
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
        /**chatEvent */
      }

      nc.closed().then(async (err) => {
        nc = null;
        console.log(
          `connection closed ${err ? " with error: " + err.message : ""}`,
        );
        await delay(5000);
        NatsController.init(subscribeToEvents);
      });
    } catch (err) {
      console.log(`error connecting to ${JSON.stringify(options)}`);
      console.log(err?.message);
      nc = null;
      await delay(5000);
      NatsController.init(subscribeToEvents);
    }
  }

  // Publish event safely
  /** Fire-and-forget publish: no reply is waited for, so it never blocks a tick. */
  public static publish(subject: string, data: any): void {
    if (!nc) {
      console.error("NATS connection not initialized");
      return;
    }
    try {
      nc.publish(subject, jc.encode(data ?? {}));
    } catch (err: any) {
      console.error(`NATS publish failed for ${subject}:`, err?.message || err);
    }
  }

  /**
   * Subscribe to a subject (wildcards allowed) and hand every message to the
   * handler. Re-subscribes after a reconnect, because init() replaces the
   * connection object.
   */
  private static rawSubscriptions: Array<{ subject: string; handler: (subject: string, data: any) => void }> = [];

  public static async subscribe(
    subject: string,
    handler: (subject: string, data: any) => void,
  ): Promise<void> {
    if (!this.rawSubscriptions.some((entry) => entry.subject === subject && entry.handler === handler)) {
      this.rawSubscriptions.push({ subject, handler });
    }
    this.attachRawSubscription(subject, handler);
  }

  private static attachRawSubscription(
    subject: string,
    handler: (subject: string, data: any) => void,
  ): void {
    if (!nc) return;
    const subscription = nc.subscribe(subject);
    (async () => {
      for await (const msg of subscription) {
        let decoded: any = null;
        try {
          decoded = jc.decode(msg.data);
        } catch {
          continue;
        }
        try {
          handler(msg.subject, decoded);
        } catch (err: any) {
          console.error(`NATS handler for ${subject} failed:`, err?.message || err);
        }
      }
    })();
  }

  private static reattachRawSubscriptions(): void {
    for (const entry of this.rawSubscriptions) {
      this.attachRawSubscription(entry.subject, entry.handler);
    }
  }

  public static async publishEvent(
    subject: string,
    data: any,
    timeout = 30000,
  ): Promise<any> {
    if (!nc) {
      console.error("NATS connection not initialized");
      return { status: 200, data: [] };
    }

    try {
      const payload = data ?? {};
      const msg = await nc.request(subject, jc.encode(payload), { timeout });
      return jc.decode(msg.data);
    } catch (err: any) {
      return { status: 200, data: [] };
    }
  }

  // Initialize JetStream safely
  private static async initJetStream() {
    if (!nc) return;

    try {
      js = nc.jetstream();
      jsm = await nc.jetstreamManager();

      // Create notifications stream if it doesn't exist
      try {
        await jsm.streams.info("NOTIFICATIONS");
      } catch {
        await jsm.streams.add({
          name: "NOTIFICATIONS",
          subjects: ["notification.send"],
          retention: RetentionPolicy.Limits,
          storage: StorageType.File,
          max_msgs: -1,
        });
      }

      console.log("JetStream initialized");
    } catch (err: any) {
      console.error("Failed to initialize JetStream:", err.message);
    }
  }

  // Publish to JetStream
  public static async publishNotificationEvent(data: any) {
    if (!js) {
      console.error("JetStream not initialized");
      return;
    }

    try {
      await js.publish("notification.send", jc.encode(data ?? {}));
    } catch (err: any) {
      console.error("JetStream publish failed:", err.message);
    }
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
