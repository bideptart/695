import { SocketController } from "@/controllers/SocketController";

export const sleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

export const subjectHandlerMap = (subject: string) => {
  const handlerMap = {
    "socket.emitRoom": SocketController.emitRoom,
    "socket.emitSocket": SocketController.emitSocket,
    "socket.emitSocketId": SocketController.emitSocketId,
  };

  return handlerMap[subject];
};

export const getClientIpFromSocket = (socket: any) => {
  const xForwardedFor = socket.handshake.headers["x-forwarded-for"];
  let ip = "";

  if (typeof xForwardedFor === "string") {
    ip = xForwardedFor.split(",")[0];
  } else if (Array.isArray(xForwardedFor)) {
    ip = xForwardedFor[0];
  } else {
    ip = socket.handshake.address ?? "";
  }

  // Remove IPv6 prefix if present
  ip = ip.replace(/^::ffff:/, "");
  if (ip === "::1") {
    ip = "127.0.0.1";
  }

  return ip;
};
