"use strict";
import secret from "@/config/secret";
import { connect, JSONCodec } from "nats";

const server = secret.NATS_URL;
const options = { reconnectTimeWait: 5 * 1000, servers: server };

const jc = JSONCodec();
let nc = null;
export class NatsController {
  public static async init() {
    try {
      nc = await connect(options);
      console.log(`NATS connected to ${nc.getServer()}`);

      nc.closed().then(async (err) => {
        nc = null;
        console.log(
          `connection closed ${err ? " with error: " + err.message : ""}`,
        );
        await delay(5000);
        NatsController.init();
      });
    } catch (err) {
      console.log(`error connecting to ${JSON.stringify(options)}`);
      console.log(err?.message);
      nc = null;
      await delay(5000);
      NatsController.init();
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
      const msg = await nc.request(subject, jc.encode(data), { timeout });
      return jc.decode(msg.data);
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
