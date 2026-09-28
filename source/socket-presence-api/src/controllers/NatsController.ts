"use strict";
import { connect, JSONCodec } from "nats";
import { CallController } from "./CallController";
import { subjectHandlerMap } from "@/utils/commonUtils";

const server = process.env.SERVER;
const options = {
  reconnectTimeWait: 5 * 1000,
  servers: server,
};
const jc = JSONCodec();
let nc: any = null;

export class NatsController {
  public static async init() {
    try {
      nc = await connect(options);

      const subConf = nc.subscribe("fsevents");
      (async () => {
        for await (const m of subConf) {
          CallController.eslEvent(jc.decode(m.data));
        }

      })();

      const domainpresence = nc.subscribe("domainpresence");
      (async () => {
        for await (const m of domainpresence) {
          CallController.eslPresenceEvent(jc.decode(m.data));
        }

      })();

      const presence = nc.subscribe("presence");
      (async () => {
        for await (const m of presence) {
          CallController.eslPresenceEvent(jc.decode(m.data));
        }

      })();

      /**presenceEvent */
      const presenceEvent = nc.subscribe("user.>");

      (async () => {
        for await (const msg of presenceEvent) {
          const subject = msg.subject;
          const data = jc.decode(msg.data);
          // console.error("Received user activity request:", subject, data);

          const handlerFn = subjectHandlerMap(subject);
          // console.error("NatsController ~ init ~ handlerFn:", handlerFn);

          // if (typeof handlerFn === "function") {
          //   try {
          //     const response = await handlerFn(data);
          //     console.error("NatsController ~ init ~ response:", response);

          //     if (response !== undefined) {
          //       msg.respond(jc.encode({ response }));
          //     } else {
          //       msg.respond(
          //         jc.encode({ error: true, message: "Handler failed" })
          //       );
          //     }
          //   } catch (err) {
          //     console.error("Handler error for subject", subject, err);
          //     msg.respond(
          //       jc.encode({ error: true, message: "Handler failed" })
          //     );
          //   }
          // } else {
          //   console.warn(`No handler found for subject: ${subject}`);
          //   msg.respond(jc.encode({ error: true, message: "Unknown subject" }));
          // }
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
                    return result;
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
      /**presenceEvent */

      nc.closed().then(async (err: any) => {
        nc = null;

        await delay(5000);
        NatsController.init();
      });
    } catch (err: any) {
      console.error(`error connecting to ${JSON.stringify(options)}`);
      console.error(err?.message);
      nc = null;
      await delay(5000);
      NatsController.init();
    }
  }

  public static async eslPublishConfernceEvents(event: unknown) {

    if (nc) {
      nc.publish("callfsevents", jc.encode(event));
    }
  }

  public static async eslPublishCacheEvents(event: unknown) {

    if (nc) {
      nc.publish("cacheevents", jc.encode(event));
    }
  }

  public static async eslPublishPresenceEvents(event: unknown) {

    if (nc) {
      nc.publish("sip.domain.oncall.user", jc.encode(event));
    }
  }

  public static async publishZohoUserEvents(event: unknown) {

    if (nc) {
      nc.publish("zoho.user.info", jc.encode(event));
    }
  }

  public static async publishAsrUpdateEvents(event: unknown) {

    if (nc) {
      nc.publish("asr.update", jc.encode(event));
    }
  }

  public static async eslOriginateCallEvents(event: unknown) {

    if (nc) {
      nc.publish("campaign", jc.encode(event));
    }
  }

  public static async publishZohoErrorEvents(event: unknown) {

    if (nc) {
      nc.publish("sip.zoho.user.lookup", jc.encode(event));
    }
  }

  public static async eslTranscriptEvents(event: unknown) {

    if (nc) {
      nc.publish("transcript.request", jc.encode(event));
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

      const decodeData: any = jc.decode(msg.data);
      return decodeData.response;
    } catch (err: any) {
      console.error(`NATS request to ${subject} failed:`, err.message);
      return {
        status: 200,
        data: [],
      };
    }
  }
}

const delay = (ms: any) => new Promise((resolve) => setTimeout(resolve, ms));
