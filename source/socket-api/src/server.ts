/*MCM_SOCKET_LOG_REDACT_V1 console output (pm2 out / error logs) is redacted the same way */
require("@/helpers/McmServiceLogRedactV1").installConsole();
import express from "express";
import http from "http";
import cors from "cors";
import hpp from "hpp";
import helmet from "helmet";
import { createHash } from "crypto";
import { Server } from "socket.io";
import secret from "./config/secret";
import logger from "./middleware/Logger";
import InternalServerCall from "./middleware/InternalServerCall";
import { SocketController } from "./controllers/SocketController";
import { NatsController } from "./controllers/NatsController";
import { ApiErrors } from "./constants/ApiErrors";
import { MainApiService } from "./services/MainApiService";

const app = express();
const router = express.Router({ strict: true });
let httpsServer: any;
const activeSocketsByToken = new Map<string, Set<string>>();

function reserveTokenConnection(authToken: string, socketId: string): string | null {
  const tokenKey = createHash("sha256").update(authToken).digest("hex");
  const socketIds = activeSocketsByToken.get(tokenKey) || new Set<string>();

  if (!socketIds.has(socketId) && socketIds.size >= secret.SOCKET_MAX_CONNECTIONS_PER_TOKEN) {
    return null;
  }

  socketIds.add(socketId);
  activeSocketsByToken.set(tokenKey, socketIds);

  return tokenKey;
}

function releaseTokenConnection(tokenKey: string, socketId: string): void {
  const socketIds = activeSocketsByToken.get(tokenKey);
  if (!socketIds) return;

  socketIds.delete(socketId);
  if (socketIds.size === 0) {
    activeSocketsByToken.delete(tokenKey);
  }
}

/* Middleware (Start) */
const allowedOrigins = [
  "https://api-qa.mycountrymobile.com",
  "https://qa.mycountrymobile.com",
  "https://ucaas-api.mycountrymobile.com",
  "https://ucaas.mycountrymobile.com",
  "http://localhost:3000",
  "http://localhost:5173",
];

app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin || allowedOrigins.indexOf(origin) !== -1) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
  }),
  // cors(),
);
app.use(hpp());
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'", "ws:", "wss:", ...allowedOrigins],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  }),
);
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));
app.use(express.static("public"));
app.use(logger);
/* Middleware (End) */

/* Server Initialization (Start) */
httpsServer = http.createServer(app);

export const io = new Server(httpsServer, {
  pingInterval: 25000,
  pingTimeout: 20000,
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
    credentials: secret.ENVIRONMENT === "development",
  },
});
/* Server Initialization (End) */

router.post("/api/update-asr", async (req, res) => {
  let data = req?.body;
  if (data) {
    data.type = "update-asr";
    NatsController.publishAsrUpdateEvents(data);
  }
  res.status(200).json({
    status: 200,
    data: [],
  });
});

// router.post("/api/v1/push-inbound-sms", InternalServerCall, sms.pushInboundSMS);
router.post("/api/v1/push-inbound-sms", InternalServerCall, (req, res) => {
  NatsController.publishEvent("user.push.inbound.sms", req.body).then((resp) => {
    res.status(resp?.statusCode || 200).json(resp);
  });
});

// router.post(
//   "/api/v1/notification-send",
//   InternalServerCall,
//   sms.notificationSend
// );
router.post("/api/v1/notification-send", InternalServerCall, (req, res) => {
  NatsController.publishEvent("user.notification.send", req.body).then((resp) => {
    res.status(resp?.statusCode || 200).json(resp);
  });
});

router.post("/api/v1/admin-notification", InternalServerCall, async (req, res) => {
  try {
    const body = req.body || {};
    const response = await NatsController.publishEvent("user.admin.notification", body);
    const deliveries = Array.isArray(response?.data) ? response.data : [];
    const role = body?.role || "GLOBAL";
    SocketController.emitAdminNotification(role, deliveries, {
      ...body?.notification,
      adminNotificationUuid: body?.adminNotificationUuid,
      unread: true,
    });

    res.status(response?.status || 200).json(response);
  } catch (error: any) {
    console.error("/api/v1/admin-notification ~ error:", error);
    res.status(500).json({
      status: 500,
      data: [{ msg: error?.message || "Unable to send notification." }],
    });
  }
});

// router.post("/api/v1/role-changed", InternalServerCall, (req, res) => {
//     NatsController.publishEvent("user.role.change.event", req.body).then(
//         (resp) => {
//             res.status(resp?.statusCode || 200).json(resp);
//         },
//     );
// });

router.post("/api/v1/user/role-update", InternalServerCall, (req, res) => {
  const { socketId, emitter, data } = req.body;

  SocketController.emitSocketId(socketId, emitter, data);

  res.status(200).json({});
});

router.post("/api/v1/user/wallet-updated", InternalServerCall, (req, res) => {
  const { socketId, emitter, data } = req.body;

  SocketController.emitSocketId(socketId, emitter, data);

  res.status(200).json({});
});

router.post("/api/v1/change-video-status", InternalServerCall, (req, res) => {
  try {
    NatsController.publishEvent("chat.prosody.events", req.body);

    NatsController.publishEvent("user.change.video.status", req.body).then(
      (resp) => {
        // Send the response back to the client
        const statusCode = resp?.statusCode || 200;
        res.status(statusCode).json(resp);
      },
      (err) => {
        // Log the error from NatsController
        console.error("/api/v1/change-video-status ~ Error publishing event:", err);

        // Send an error response if something goes wrong
        res.status(500).json({ message: "Internal Server Error", error: err.message });
      },
    );
  } catch (error) {
    // Catch any unexpected errors in the route handler
    console.error("/api/v1/change-video-status ~ Unexpected error:", error);
    res.status(500).json({ message: "Internal Server Error", error: error.message });
  }
});

router.post("/api/v1/video-recording-file", InternalServerCall, (req, res) => {
  try {
    NatsController.publishEvent("chat.recording.file", req.body).then(
      (resp) => {
        const statusCode = resp?.statusCode || 200;
        res.status(statusCode).json(resp);
      },
      (err) => {
        console.error("/api/v1/video-recording-files ~ Error publishing event:", err);

        res.status(500).json({ message: "Internal Server Error", error: err.message });
      },
    );
  } catch (error) {
    // Catch any unexpected errors in the route handler
    console.error("/api/v1/video-recording-file ~ Unexpected error:", error);
    res.status(500).json({ message: "Internal Server Error", error: error.message });
  }
});

// router.post("/api/v1/change-video-status", InternalServerCall, (req, res) => {
//   NatsController.publishEvent("user.change.video.status", req.body).then(
//     (resp) => {
//       res.status(resp?.statusCode || 200).json(resp);
//     }
//   );
// });

router.post("/api/v1/publish-event", InternalServerCall, (req, res) => {
  NatsController.publishEvent("user.publish.general.event", req.body).then((resp) => {
    res.status(resp?.statusCode || 200).json(resp);
  });
});

router.post("/api/v1/account-delete", InternalServerCall, (req, res) => {
  NatsController.publishEvent("user.account.delete", req.body).then((resp) => {
    res.status(resp?.statusCode || 200).json(resp);
  });
});

router.post("/api/v1/transfer-call", InternalServerCall, (req, res) => {
  const data = req.body?.data || req.body;
  if (data) {
    data.type = "call-transfer";
    NatsController.eslPublishConfernceEvents(data);
  }

  res.status(200).json({});
});

// Supervisor listen / whisper / barge / takeover for server-side callers
// (same trust model as transfer-call: internal hosts only). Body:
// { mode, domain, supervisor_extension, target_uuid | agent_extension }
router.post("/api/v1/monitor-call", InternalServerCall, async (req, res) => {
  const data = { ...(req.body?.data || req.body || {}), type: "call-monitor" };
  const resp = await NatsController.publishEvent("callcenter.monitor", data, 10000);
  const result = resp && typeof resp === "object" && "ok" in resp ? resp : { ok: false, error: "call manager did not answer" };
  res.status(result.ok ? 200 : 422).json(result);
});

router.post("/api/v1/event-task/update", InternalServerCall, (req, res) => {
  const { socketId, emitter, data } = req.body;

  SocketController.emitSocketId(socketId, emitter, {});

  if (data?.mode === "CHAT") {
    NatsController.publishEvent("chat.task.update", data);
  }

  res.status(200).json({});
});

router.post("/api/v1/event-task/count", InternalServerCall, (req, res) => {
  const { socketId, emitter, data } = req.body;

  SocketController.emitSocketId(socketId, emitter, data);

  res.status(200).json({});
});

router.post("/api/v1/storage-limit-data", InternalServerCall, (req, res) => {
  const { socketId, emitter, data } = req.body;

  SocketController.emitSocketId(socketId, emitter, data);

  res.status(200).json({});
});

router.post("/api/v1/chat-update-user-data", InternalServerCall, (req, res) => {
  NatsController.publishEvent("chat.update.user-data", req.body);
  res.status(200).json({});
});

router.post("/api/v1/meeting/update", InternalServerCall, (req, res) => {
  const { socketId, emitter, data } = req.body;

  SocketController.emitSocketId(socketId, emitter, {});

  if (data?.mode === "CHAT") {
    NatsController.publishEvent("chat.event.update", data);
  }

  res.status(200).json({});
});

// router.post(
//   "/api/v1/notification-setting-update",
//   InternalServerCall,
//   sms.notificationSettingUpdate
// );
router.post("/api/v1/notification-setting-update", InternalServerCall, (req, res) => {
  NatsController.publishEvent("user.notification.setting.update", req.body).then((resp) => {
    res.status(resp?.statusCode || 200).json(resp);
  });
});

router.post("/api/v1/callcenter-update-webhook", (req, res) => {
  NatsController.publishEvent("user.call.activity", req.body).then((resp) => {
    res.status(resp?.statusCode || 200).json(resp);
  });
});

// router.post(
//   "/api/v1/notification-status",
//   InternalServerCall,
//   sms.notificationStatus
// );
router.post("/api/v1/notificationStatus", InternalServerCall, (req, res) => {
  NatsController.publishEvent("user.notification.status", req.body).then((resp) => {
    res.status(resp?.statusCode || 200).json(resp);
  });
});

/** router.post("/api/v1/push-voicemail-notification", InternalServerCall, sms.pushVoicemailNotification); */

(async () => {
  if (secret.ENVIRONMENT === "production") {
    console.log("===>NatsController (Start)<===");
    await NatsController.init();
    console.log("===>NatsController (End)<===");
  } else {
    console.warn("NatsController skipped because SERVER is not configured in environment");
  }

  if (secret.ENVIRONMENT === "development" || secret.ENVIRONMENT === "production") {
    await SocketController.validateActiveConnection();
  }

  httpsServer.listen(secret.PORT, async () => {
    // await AuthRepository.handleQueueTask();
    await SocketController.handleQueueTask();
    console.log(`PROXY localhost:${secret.PORT}`);
  });
})();

// io.on("connection", SocketController.connection);

io.engine.use(async (req: any, res: any, next: any) => {
  const isHandshake = req?._query?.sid === undefined;
  if (!isHandshake) {
    return next();
  }

  const requestUrl = new URL(req.url || "", "http://localhost");
  const authToken = requestUrl.searchParams.get("token")?.trim();

  if (!authToken) {
    res.writeHead(401, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ status: 401, message: "Authentication error" }));
  }

  try {
    req.socketAuthToken = authToken;

    if (authToken === secret.PRIVATE_CALL_SECRET) {
      req.socketUser = { type: "transcribe" };
    } else {
      const tokenParts = authToken.split(".");
      if (tokenParts.length !== 3 || !tokenParts.every(Boolean)) {
        throw new Error("Invalid token");
      }

      // Main API is the JWT authority for signature, expiry, and issuer validation.
      const mainApiResponse = await MainApiService.callMainApi("socket-verify", "POST", `Bearer ${authToken}`);
      const user = mainApiResponse?.data?.data?.result?.user;

      if (!user) {
        throw new Error("Invalid token");
      }

      req.socketUser = user;
    }

    next();
  } catch (error: any) {
    console.warn("server.ts ~ socket authentication failed:", error?.message);
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: 401, message: "Authentication error" }));
  }
});

io.use((socket, next) => {
  try {
    const req = socket.request as any;
    const authToken = req?.socketAuthToken;
    const socketUser = req?.socketUser;

    if (!authToken || !socketUser) {
      return next(new Error("Authentication error"));
    }

    if (authToken !== secret.PRIVATE_CALL_SECRET) {
      const tokenConnectionKey = reserveTokenConnection(authToken, socket.id);

      if (!tokenConnectionKey) {
        return next(new Error("Connection limit exceeded"));
      }

      socket.once("disconnect", () => {
        releaseTokenConnection(tokenConnectionKey, socket.id);
      });
    }

    (socket as any).user = socketUser;
    next();
  } catch (error: any) {
    console.warn("server.ts ~ error-2:", error);
    next(new Error(`Authentication error: ${error?.message}`));
  }
}).on("connection", SocketController.connection);

app.use(router);

app.use("*", (req, res) => {
  req;
  res.status(200).json({ msg: `Websocket connected. ${ApiErrors?.NotFound?.message}` });
});

console.log(`===>ENVIRONMENT -->${secret.ENVIRONMENT}<-- (Start)<===`);
