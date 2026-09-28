import { AuthRepository } from "@/repositories/AuthRepository";
import { NatsController } from "./NatsController";

import dotenv from "dotenv";
dotenv.config();

export class CallController {
  public static eslEvent(event: any) {

    switch (event.action) {
      case "transcript":
        if (event.socketId) {
          NatsController.publishEvent("socket.emitSocketId", {
            socketId: event.socketId,
            emitter: event.action,
            payload: event.data,
          });
        } else {
          NatsController.publishEvent("socket.emitSocketId", {
            socketId: event.domain,
            emitter: event.action,
            payload: event.data,
          });
        }
        break;

      case "conf-upd":
        if (event?.members?.length > 0) {
          // Code added by Pankaj we checking ang get unique member array of object
          let uniqueMember = [
            ...new Map(
              event.members.map((obj: any) => [obj.uniqueId, obj]),
            ).values(),
          ];
          //
          event.members.forEach((item: any) => {
            // SocketController.emitRoom(event.user, event.action, event.members);
            NatsController.publishEvent("socket.emitRoom", {
              socketId: event.user,
              emitter: event.action,
              //payload: event.members,
              payload: uniqueMember,
            });
          });
        } else {
          //   SocketController.emitRoom(event.user, event.action, {
          //     confID: event.confId,
          //   });
          NatsController.publishEvent("socket.emitRoom", {
            socketId: event.user,
            emitter: event.action,
            payload: { confID: event.confId },
          });
        }
        break;
      case "logout":
    }
  }

  public static eslPresenceEvent(event: any) {

    if (event["Event-Category"] === "presence") {
      AuthRepository.callActivity(event);
    }

    // SocketController.emitRoom(
    //   event["From-Realm"],
    //   event["Event-Category"],
    //   event
    // );
    NatsController.publishEvent("socket.emitRoom", {
      socketId: event["From-Realm"],
      emitter: event["Event-Category"],
      payload: event,
    });
  }

  public static eslSMSEvent(event: any) {
    /** console.error("CallController ~ eslSMSEvent ~ event:", event); */
    event.extension.forEach((extension: any) => {
      //   SocketController.emitRoom(
      //     `${extension}${event.domain}`,
      //     "inbound-sms",
      //     event
      //   );
      NatsController.publishEvent("socket.emitRoom", {
        socketId: `${extension}${event.domain}`,
        emitter: "inbound-sms",
        payload: event,
      });
    });
  }
}
