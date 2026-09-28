"use strict";
import secret from "@/config/secret";
import { natsSchemas } from "@/schemas/Nats";
import { NatsValidator } from "@/middleware/NatsValidator";
import { subjectHandlerMap } from "@/utils/commonUtils";
import { connect, JSONCodec } from "nats";

const server = secret.NATS_URL;
const options = { reconnectTimeWait: 5 * 1000, servers: server };

const jc = JSONCodec();
let nc: any = null;
export class NatsController {
  public static async init() {
    try {
      nc = await connect(options);
      console.log(`NATS connected to ${nc.getServer()}`);

      /**chatEvent */
      const chatEvent = nc.subscribe("chat.>");

      (async () => {
        for await (const msg of chatEvent) {
          const subject = msg.subject;
          const decodeData: any = jc.decode(msg.data);
          const data = decodeData?.doc || decodeData;

          const schema = natsSchemas[subject];
          if (!schema) {
            console.warn(`⚠️ No schema defined for chat event: ${subject}`);

            msg.respond(
              jc.encode({
                status: 422,
                success: false,
                error: {
                  message:
                    "Unable to process your request at the moment. Please try again.",
                },
              }),
            );

            continue;
          }

          const { error } = await NatsValidator(schema, data);
          if (error) {
            console.error(`❌ Validation failed for ${subject}:`, error);

            msg.respond(
              jc.encode({
                status: 422,
                success: false,
                error: {
                  message: error,
                },
              }),
            );

            continue; // or publish to dead-letter
          }

          const handlerFn = await subjectHandlerMap(subject);
          if (typeof handlerFn === "function") {
            try {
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
      /**chatEvent */

      nc.closed().then(async (err: any) => {
        nc = null;
        console.warn(
          `connection closed ${err ? " with error: " + err.message : ""}`,
        );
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

  public static async publishEvent(subject: string, data: any): Promise<any> {
    if (!nc) {
      console.error("NATS connection not initialized");
      return {
        status: 200,
        data: [],
      };
    }

    try {
      nc.publish(subject, jc.encode(data));
      return {
        status: 200,
        data: [],
      };
    } catch (err: any) {
      console.error(`NATS publish to ${subject} failed:`, err.message);
      return {
        status: 200,
        data: [],
      };
    }
  }

  public static async RequestEvent(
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
      const msg = await nc.request(subject, jc.encode(data), { timeout });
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

const delay = (ms: any) => new Promise((resolve) => setTimeout(resolve, ms));
