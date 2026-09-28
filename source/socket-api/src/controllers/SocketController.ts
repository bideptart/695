"use strict";

import { getClientIpFromSocket } from "@/utils/commonUtils";
import { io } from "../server";
import { NatsController } from "./NatsController";
import {
    IDeleteNotification,
    UpdateInboundSMSCountNew,
} from "@/interfaces/SmsInterface";
import { MainApiService } from "@/services/MainApiService";
import secret from "@/config/secret";
import { log } from "winston";

const BLOCKED_PAYLOAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SQL_INJECTION_PATTERN =
    /((;|--|\/\*)\s*(drop|union|insert|delete|alter|truncate|update|select)\b|\bdrop\s+table\b|\bunion\s+select\b|\binsert\s+into\b|\bdelete\s+from\b|\balter\s+table\b|\btruncate\s+table\b|\bor\s+1\s*=\s*1\b)/i;
const NOSQL_INJECTION_STRING_PATTERN = /[{,]\s*["']?\$[a-zA-Z_][\w-]*["']?\s*:/;
const NATS_RATE_LIMITS: Record<string, { max: number; windowMs: number }> = {
    "nats-get-chat-messages": { max: 10, windowMs: 10_000 },
    "nats-global-search": { max: 5, windowMs: 10_000 },
    "nats-search-message": { max: 5, windowMs: 10_000 },
};
const natsRateLimitStore = new Map<string, number[]>();

export class SocketController {
    private static isNatsEventAllowed(
        socket: any,
        event: string,
        config: { max: number; windowMs: number },
    ) {
        const userKey =
            socket?.user?.userUuid ||
            socket?.user?.user_uuid ||
            socket?.user?.uuid ||
            socket?.user?.id ||
            socket?.id;
        const rateLimitKey = `${userKey}:${event}`;
        const now = Date.now();
        const timestamps = (natsRateLimitStore.get(rateLimitKey) || []).filter(
            (timestamp) => now - timestamp < config.windowMs,
        );

        if (timestamps.length >= config.max) {
            natsRateLimitStore.set(rateLimitKey, timestamps);
            return false;
        }

        timestamps.push(now);
        natsRateLimitStore.set(rateLimitKey, timestamps);
        return true;
    }

    private static applyNatsRateLimit(socket: any) {
        socket.use((packet: any[], next: any) => {
            const event = packet?.[0];
            const config = typeof event === "string" ? NATS_RATE_LIMITS[event] : null;

            if (!config) {
                return next();
            }

            if (SocketController.isNatsEventAllowed(socket, event, config)) {
                return next();
            }

            const callback = packet?.[packet.length - 1];
            if (typeof callback === "function") {
                callback({ status: 429, msg: "Too many requests" });
            }
        });
    }

    private static sanitizeNatsPayload(payload: any) {
        const sanitizeString = (value: string) => {
            if (
                SQL_INJECTION_PATTERN.test(value) ||
                NOSQL_INJECTION_STRING_PATTERN.test(value)
            ) {
                throw new Error("Invalid payload content");
            }

            return value
                .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
                .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
                .replace(/<[^>]*>/g, "")
                .replace(/\bon\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi, "")
                .replace(/\bjavascript\s*:/gi, "")
                .replace(/\0/g, "");
        };

        const sanitizeValue = (value: any): any => {
            if (typeof value === "string") {
                return sanitizeString(value);
            }

            if (Array.isArray(value)) {
                return value.map((item) => sanitizeValue(item));
            }

            if (value && typeof value === "object") {
                return Object.entries(value).reduce((sanitized: any, [key, item]) => {
                    if (
                        key.startsWith("$") ||
                        key.includes(".") ||
                        BLOCKED_PAYLOAD_KEYS.has(key)
                    ) {
                        throw new Error("Invalid payload key");
                    }

                    sanitized[key] = sanitizeValue(item);
                    return sanitized;
                }, {});
            }

            return value;
        };

        const sanitizeSlateNode = (node: any): any => {
            if (!node || Array.isArray(node) || typeof node !== "object") {
                throw new Error("Invalid message node");
            }

            if (typeof node.text === "string") {
                return sanitizeValue(node);
            }

            if (typeof node.type !== "string" || !Array.isArray(node.children)) {
                throw new Error("Invalid message node");
            }

            const sanitizedNode = sanitizeValue({ ...node, children: [] });
            sanitizedNode.children = node.children.map((child: any) =>
                sanitizeSlateNode(child),
            );

            return sanitizedNode;
        };

        const sanitizedPayload = sanitizeValue(payload || {});

        if (payload?.message !== undefined) {
            if (!Array.isArray(payload?.message)) {
                throw new Error("Invalid message schema");
            }

            sanitizedPayload.message = payload.message.map((node: any) =>
                sanitizeSlateNode(node),
            );
        }

        return sanitizedPayload;
    }

    private static handleNatsEvent(
        socket: any,
        event: string,
        doc: any,
        callback: any,
    ) {
        try {
            doc = SocketController.sanitizeNatsPayload(doc);
        } catch (error: any) {
            if (typeof callback === "function") {
                callback({ status: 422, msg: error?.message || "Invalid payload" });
            }
            return;
        }

        doc = { ...doc, socketId: socket?.id, socketUser: socket?.user };
        const natsEvent = event.replace(/-/g, ".").replace(/nats/g, "chat");

        NatsController.publishEvent(natsEvent, doc).then((resp) => {
            if (typeof callback === "function") {
                callback(resp);
            }
        });
    }

    public static connection(socket: any) {
        SocketController.applyNatsRateLimit(socket);
        const userType = socket.user?.type;

        if (userType === "transcribe") {
            return SocketController.connectionTranscribe(socket);
        } else if (userType === "aiBot") {
            return SocketController.connectionAiBot(socket);
        } else if (userType === "guest") {
            return SocketController.connectionGuest(socket);
        }

        return SocketController.connectionRegister(socket);
    }

    public static connectionTranscribe(socket: any) {
        console.error("SocketController ~ connectionTranscribe");

        socket.on("transcribe-con", async (doc: any, callback: any) => {
            socket.join("transcribe");

            if (typeof callback === "function") {
                callback({
                    status: 200,
                    msg: "Transcribe socket connected.",
                });
            }
        });

        socket.on("transcribe-detail", async (doc: any, callback: any) => {
            NatsController.publishEvent("chat.transcribe.detail", doc);

            if (typeof callback === "function") {
                callback({
                    status: 200,
                    msg: "Transcribe detail received.",
                });
            }
        });

        socket.on("disconnect", () => {
            console.log("SocketController ~ connectionTranscribe ~ disconnect");
        });
    }

    public static connectionAiBot(socket: any) {
        socket.on("con", async ({ doc }: any, callback: any) => {
            console.log("SocketController ~ connectionAiBot ~ doc:", doc);
            const docDataDeviceType = doc?.data?.device_type ?? null;

            if (!doc?.token) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Token is required" });
                }
                return;
            }
            if (!doc?.domain) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Domain is required" });
                }
                return;
            }
            if (!["desktop", "mobile", "browser"].includes(docDataDeviceType)) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Invalid device type" });
                }
                return;
            }
            if (!doc?.userUuid) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "User UUID is required" });
                }
                return;
            }
            if (!doc?.companyUuid) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Company UUID is required" });
                }
                return;
            }
            if (!doc?.agentId) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "AgentId is required" });
                }
                return;
            }
            if (!doc?.integrationId) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "IntegrationId is required" });
                }
                return;
            }

            socket.join(doc?.userUuid);
            socket.join(doc?.domain);
            /** console.log("SocketController ~ con ~ Socket joined:", user, socket.id); */

            const ipAddress = await getClientIpFromSocket(socket);
            doc.data = {
                ...doc?.data,
                ip_address: ipAddress,
                page: doc?.domain,
            };

            const token = secret.PRIVATE_CALL_SECRET;

            const mainApiResponse = await MainApiService.callMainApi(
                "user/list/chat", // Main API endpoint
                "POST",
                token,
                {
                    company_uuid: doc?.companyUuid,
                    agent_uuid: doc?.agentId,
                    queue_uuid: doc?.data?.queue,
                },
            );

            const receiverSocketId = (
                mainApiResponse?.data?.data?.result?.rows || []
            )
                .map((item: any) => item.user_uuid)
                .filter(Boolean);

            const natsPayload = {
                chatId: doc?.userUuid,
                companyUuid: doc?.companyUuid,
                agentId: doc?.agentId,
                integrationId: doc?.integrationId,
                token: doc?.token,
                email: doc?.email || "",
                phone: doc?.phone || doc?.data?.phone || "",
                name: doc?.fullName || "",
                users: receiverSocketId,
                data: doc.data,
            };

            NatsController.publishEvent("chat.bot.request", natsPayload);

            if (typeof callback === "function") {
                callback({
                    status: 200,
                    msg: "Socket connected.",
                });
            }
        });

        /**chat events */
        for (let event of [
            "nats-send-message",
            "nats-fetch-chat",
            "nats-create-new-chat",
            "nats-get-chat-messages",
            "nats-get-next-chat-messages",
            "nats-handle-unread",
            "nats-typing",
            "nats-delete-message",
            "nats-update-message",
            "nats-react-on-message",
            "nats-thread-list",
            "nats-search-message",
            "nats-message-seen-list",
            "nats-attachments",
            "nats-end-conversation",
        ]) {
            socket.on(event, async (doc: any, callback: any) => {
                SocketController.handleNatsEvent(socket, event, doc, callback);
            });
        }
        /**chat events */

        socket.on("contact-add", async (doc: any, callback: any) => {
            let { user_uuid, company_uuid, name, dob, email, phone, address } = doc;

            if (user_uuid && company_uuid) {
                const normalizeField = (value: any) =>
                    value === null || value === undefined ? "" : String(value).trim();
                name = normalizeField(name);
                dob = normalizeField(dob);
                email = normalizeField(email);
                phone = normalizeField(phone);
                address = normalizeField(address);

                const hasAnyContactDetails = [name, dob, email, phone, address].some(
                    Boolean,
                );

                if (hasAnyContactDetails) {
                    const [first_name = "", last_name = ""] = name
                        .split(/\s+/)
                        .filter(Boolean);
                    phone = phone
                        ? ((p) => (p.startsWith("+") ? p : "+" + p))(
                            phone.replace(/\s+/g, ""),
                        )
                        : "";
                    const token = secret.PRIVATE_CALL_SECRET;

                    const payload = {
                        ai_user_id: user_uuid,
                        call_uuid: "",
                        company_uuid: company_uuid,
                        first_name: first_name || "Unknown",
                        last_name: last_name || "Contact",
                        phone,
                        email,
                        dob,
                        address,
                    };

                    void MainApiService.callMainApi(
                        "ai/schedule/callback", //contact/add/ai
                        "POST",
                        token,
                        payload,
                    ).catch((error: any) => {
                        console.error("SocketController ~ contact-add ~ ai/schedule/callback failed:", error?.message || error);
                    });
                } else {
                    console.log("ChatBoatManager ~ connectionAiBot ~ contact-add ~ skipped mainApiService call (no contact details provided)");
                }

                if (typeof callback === "function") {
                    callback({ status: 200, msg: "Contact added successfully." });
                }
            } else {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Missing required fields" });
                }
            }
        });

        socket.on("disconnect", () => {
            console.log("SocketController ~ connectionAiBot ~ socket.user:", socket.user);
        });
    }

    public static connectionGuest(socket: any) {
        socket.on("con", async ({ doc }: any, callback: any) => {
            console.log("SocketController ~ connectionGuest ~ doc:", doc);
            const docDataDeviceType = doc?.data?.device_type ?? null;

            if (!["desktop", "mobile", "browser"].includes(docDataDeviceType)) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Invalid device type" });
                }
                return;
            }
            if (!doc?.userUuid) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "User UUID is required" });
                }
                return;
            }
            if (!doc?.email) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Email is required" });
                }
                return;
            }
            if (!doc?.fullName) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Full name is required" });
                }
                return;
            }

            socket.join(doc?.userUuid);
            /** console.log("SocketController ~ con ~ Socket joined:", user, socket.id); */

            if (typeof callback === "function") {
                callback({
                    status: 200,
                    msg: "Socket connected.",
                });
            }
        });

        /**chat events */
        for (let event of [
            "nats-send-message",
            "nats-fetch-chat",
            "nats-create-new-chat",
            "nats-update-channel",
            "nats-delete-channel",
            "nats-get-chat-messages",
            "nats-get-pinned-chats",
            "nats-get-next-chat-messages",
            "nats-handle-unread",
            "nats-typing",
            "nats-delete-message",
            "nats-revert-chat",
            "nats-delete-chat",
            "nats-add-to-fav",
            "nats-update-message",
            "nats-pin-conversation",
            "nats-pin-message",
            "nats-react-on-message",
            "nats-create-folder",
            "nats-delete-folder",
            "nats-update-folder",
            "nats-get-folders-by-chat-id",
            "nats-create-note",
            "nats-delete-note",
            "nats-update-note",
            "nats-get-note-by-chat-id",
            "nats-make-call",
            "nats-update-call",
            "nats-activity-list",
            "nats-thread-list",
            "nats-update-member-from-channel",
            "nats-search-message",
            "nats-meet-initiate",
            "nats-meet-terminate",
            "nats-meet-invite",
            "nats-meet-invite-accept",
            "nats-meet-invite-decline",
            "nats-meet-end",
            "nats-meet-leave",
            "nats-meet-invite-missed",
            "nats-update-chat-name",
            "nats-activity-status",
            "nats-toggle-sub-admin",
            "nats-update-group-image",
            "nats-remove-group-image",
            "nats-manage-mute",
            "nats-exit-group",
            "nats-message-seen-list",
            "nats-leave-before-join",
            "nats-user-kicked",
            "nats-global-search",
            "nats-approve-waiting-room",
            "nats-decline-waiting-room",
            "nats-attachments",
            "nats-ai-accept",
            "nats-ai-decline",
            "nats-end-conversation",
        ]) {
            socket.on(event, async (doc: any, callback: any) => {
                SocketController.handleNatsEvent(socket, event, doc, callback);
            });
        }
        /**chat events */

        socket.on("disconnect", () => {
            console.log("SocketController ~ connectionGuest ~ disconnect ~ socket.user:", socket.user);
        });
    }

    public static connectionRegister(socket: any) {
        socket.on("con", async ({ doc }: any, callback: any) => {
            const docDataDeviceType = doc?.data?.device_type ?? null;

            if (!doc?.domain) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Domain is required" });
                }
                return;
            }
            if (!["desktop", "mobile", "browser"].includes(docDataDeviceType)) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Invalid device type" });
                }
                return;
            }
            if (!doc?.userId) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "User ID is required" });
                }
                return;
            }
            if (!doc?.userUuid) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "User UUID is required" });
                }
                return;
            }
            if (!doc?.companyUuid) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Company UUID is required" });
                }
                return;
            }
            if (!doc?.email) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Email is required" });
                }
                return;
            }
            if (!doc?.extension) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Extension is required" });
                }
                return;
            }
            if (!doc?.fullName) {
                if (typeof callback === "function") {
                    callback({ status: 422, msg: "Full name is required" });
                }
                return;
            }

            const user = `${doc.userId}${doc.domain}`;
            socket.join(doc?.domain);
            socket.join(user);
            socket.join(doc?.userUuid);
            /** console.log("SocketController ~ con ~ Socket joined:", user, socket.id); */

            const ipAddress = await getClientIpFromSocket(socket);
            doc.data = {
                ...doc?.data,
                ip_address: ipAddress,
            };

            const eventObj = {
                socketId: socket.id,
                userUuid: doc?.userUuid,
                userId: doc?.userId,
                companyUuid: doc?.companyUuid,
                sessionId: doc?.sessionId,
                siteId: doc?.siteId,
                fullName: doc?.fullName,
                domain: doc?.domain,
                extension: doc?.extension,
                email: doc?.email,
                deviceType: docDataDeviceType,
                // deviceToken: doc.deviceToken || null,
                // deviceTokenVoip: doc.deviceTokenVoip || null,
                data: doc?.data,
            };

            NatsController.publishEvent("chat.fetch.chat", {
                userID: doc?.userUuid,
                socketId: socket.id,
                socketUser: socket?.user,
            });

            NatsController.publishEvent("chat.fetch.agent.chat", {
                userID: doc?.userUuid,
                socketId: socket.id,
                socketUser: socket?.user,
            });

            NatsController.publishEvent("chat.bot.request.list", {
                userID: doc?.userUuid,
                socketId: socket.id,
                socketUser: socket?.user,
            });

            NatsController.publishEvent("user.connect", eventObj).then(() => {
                if (typeof callback === "function") {
                    callback({
                        status: 200,
                        msg: "Socket connected.",
                    });
                }
            });
        });

        for (let event of [
            "add-call-conf",
            "remove-call-conf",
            "call-seperate",
            "merge-call",
            "presence",
            "call-hangup",
            "park-call",
            "call-transfer",
        ]) {
            // console.log(
            //   "event [" + event + "] sending event from socketId [" + socket.id + "]"
            // );
            socket.on(event, async (_event: any) => {
                let data = _event?.data;
                if (data) {
                    data.type = event;
                    /* MCM_RESCUE_PIN: a supervisor ending a stuck call from the board; tenant and
                       requester come from the token and the line is written down. */
                    if (event === "call-hangup" && data.rescue) {
                        const u = socket?.user || {};
                        data.domain = String(u.domain || "").trim();
                        data.requested_by = u.uuid || u.user_uuid || u.userUuid || "";
                        data.supervisor_extension = String(u.extension || "").trim();
                        console.log(JSON.stringify({ kind: "rescue-action", action: "cancel", participant_type: "supervisor", supervisor_extension: data.supervisor_extension, target_call_uuid: data.uuid || data.sipCallId || "", domain: data.domain, requested_by: data.requested_by, at: new Date().toISOString() }));
                    }
                    /* MCM_TAKE_CALL: a transfer asked for from a browser lands only on the
                       asker's own extension in their own tenant. Never a name the browser
                       chose - the call manager would move any call anywhere. */
                    if (event === "call-transfer") {
                        const u = socket?.user || {};
                        data.value = String(u.extension || "").trim();
                        data.domain = String(u.domain || "").trim();
                        data.requested_by = u.uuid || u.user_uuid || u.userUuid || "";
                        if (!data.value || !data.domain) { console.warn("[take-call] refused: no extension/domain on the token"); return; }
                        console.log(`[take-call] ${data.domain} ext ${data.value} takes ${data.uuid || data.sipCallId || "?"}`);
                    }
                    NatsController.eslPublishConfernceEvents(data);
                }
            });
        }

        /**
         * Supervisor listen / whisper / barge / takeover. The tenant and the
         * supervisor's own extension come from the verified token (socket.user),
         * never from the browser, so a client cannot ask to monitor another
         * company's call. esl-manager answers on callcenter.monitor.
         */
        socket.on("call-monitor", async (_event: any, callback: any) => {
            const data = { ...(_event?.data || _event || {}) };
            const user = socket?.user || {};
            const trustedDomain = String(user?.domain || "").trim();
            const trustedExtension = String(user?.extension || "").trim();
            if (trustedDomain) data.domain = trustedDomain;
            if (trustedExtension) data.supervisor_extension = trustedExtension;
            data.requested_by = user?.uuid || user?.user_uuid || user?.userUuid || "";
            data.type = "call-monitor";
            delete data.endpoint_override;
            /* MCM_MONITOR_LOG (8.5): one typed line per action - supervisor -> agent leg -> customer. */
            console.log(JSON.stringify({ kind: "monitor-action", participant_type: "supervisor", mode: data.code || data.mode || data.action || "listen", supervisor_extension: trustedExtension, target_call_uuid: data.call_uuid || data.uuid || "", domain: trustedDomain, requested_by: data.requested_by, at: new Date().toISOString() }));

            const resp = await NatsController.publishEvent("callcenter.monitor", data, 10000);
            const result = resp && typeof resp === "object" && "ok" in resp ? resp : { ok: false, error: "call manager did not answer" };
            if (typeof callback === "function") {
                callback({ status: result.ok ? 200 : 422, ...result });
            }
        });

        /**
         * Parked calls in this tenant's lot, for the console's parked strip.
         * Read-only; the tenant comes from the verified token, never the browser.
         * esl-manager answers on callcenter.park.lots.
         */
        socket.on("park-lots", async (_event: any, callback: any) => {
            const user = socket?.user || {};
            const trustedDomain = String(user?.domain || "").trim();
            const data: any = { type: "park-lots", domain: trustedDomain, requested_by: user?.uuid || user?.user_uuid || "" };
            const resp = await NatsController.publishEvent("callcenter.park.lots", data, 8000);
            const result = resp && typeof resp === "object" && "ok" in resp ? resp : { ok: false, rows: [], error: "call manager did not answer" };
            if (typeof callback === "function") {
                callback({ status: result.ok ? 200 : 422, ...result });
            }
        });

        /**
         * Calls on hold anywhere in this tenant, for the console strip's "Take".
         * Read-only; the tenant comes from the verified token. esl-manager
         * answers on callcenter.held.calls.
         */
        socket.on("held-calls", async (_event: any, callback: any) => {
            const user = socket?.user || {};
            const trustedDomain = String(user?.domain || "").trim();
            const data: any = { type: "held-calls", domain: trustedDomain, requested_by: user?.uuid || user?.user_uuid || "" };
            const resp = await NatsController.publishEvent("callcenter.held.calls", data, 8000);
            const result = resp && typeof resp === "object" && "ok" in resp ? resp : { ok: false, rows: [], error: "call manager did not answer" };
            if (typeof callback === "function") {
                callback({ status: result.ok ? 200 : 422, ...result });
            }
        });

        for (let event of [
            "transcript",
            "transcript-stop",
            "transcript-restart",
            "transcript-prerecorded",
        ]) {
            socket.on(event, async (_event: any) => {
                let data = _event?.data;
                if (data) {
                    data.type = event;
                    NatsController.eslTranscriptEvents(data);
                }
            });

            //   socket.on(event, async (_event: any, callback: any) => {
            //     let data = _event?.data;

            //     if (data) {
            //       data.type = event;

            //       NatsController.publishEvent('transcript.request', data).then((resp) => {
            //         if (typeof callback === "function") {
            //           callback(resp);
            //         }
            //       });
            //     }
            //   });
        }

        for (let event of [
            "update-group",
            "update-ivr",
            "update-profile",
            "update-number",
            "update-queue",
        ]) {
            socket.on(event, async (_event: any) => {
                const data = _event?.data;
                if (data) {
                    data.type = event;
                    NatsController.eslPublishCacheEvents(data);
                }
            });
        }

        for (let event of ["on-call-user"]) {
            // console.log(
            //   "event [" + event + "] sending event from socketId [" + socket.id + "]"
            // );
            socket.on(event, async (_event: any) => {
                const data = _event?.data;
                if (data) {
                    data.type = event;
                    NatsController.eslPublishPresenceEvents(data);
                }
            });
        }

        for (let event of ["change-language", "change-password", "logout"]) {
            // console.log(
            //   "event [" + event + "] sending event from socketId [" + socket.id + "]"
            // );
            socket.on(event, async (_event: any) => {
                const data = _event?.data;
                if (data) {
                    //   CallController.eslEvent(data);
                }
            });
        }

        /**chat events */
        for (let event of [
            "nats-send-message",
            "nats-fetch-chat",
            "nats-fetch-agent-chat",
            "nats-create-new-chat",
            "nats-update-channel",
            "nats-delete-channel",
            "nats-get-chat-messages",
            "nats-get-pinned-chats",
            "nats-get-next-chat-messages",
            "nats-handle-unread",
            "nats-typing",
            "nats-delete-message",
            "nats-revert-chat",
            "nats-delete-chat",
            "nats-add-to-fav",
            "nats-update-message",
            "nats-pin-conversation",
            "nats-pin-message",
            "nats-pin-folder",
            "nats-pin-folder-attachment",
            "nats-pin-note",
            "nats-react-on-message",
            "nats-create-folder",
            "nats-delete-folder",
            "nats-update-folder",
            "nats-get-folders-by-chat-id",
            "nats-create-note",
            "nats-delete-note",
            "nats-update-note",
            "nats-get-note-by-chat-id",
            "nats-make-call",
            "nats-update-call",
            "nats-activity-list",
            "nats-thread-list",
            "nats-update-member-from-channel",
            "nats-search-message",
            "nats-meet-initiate",
            "nats-meet-terminate",
            "nats-meet-invite",
            "nats-meet-invite-accept",
            "nats-meet-invite-decline",
            "nats-meet-end",
            "nats-meet-leave",
            "nats-meet-invite-missed",
            "nats-update-chat-name",
            "nats-activity-status",
            "nats-toggle-sub-admin",
            "nats-update-group-image",
            "nats-remove-group-image",
            "nats-manage-mute",
            "nats-exit-group",
            "nats-message-seen-list",
            "nats-leave-before-join",
            "nats-user-kicked",
            "nats-global-search",
            "nats-approve-waiting-room",
            "nats-decline-waiting-room",
            "nats-attachments",
            "nats-ai-accept",
            "nats-ai-decline",
            "nats-end-conversation",
        ]) {
            socket.on(event, async (doc: any, callback: any) => {
                SocketController.handleNatsEvent(socket, event, doc, callback);
            });
        }
        /**chat events */

        socket.on("user-activity-list", async (doc: any, callback: any) => {
            // AuthRepository.userActivityList(doc).then((resp) => {
            //   if (typeof callback === "function") {
            //     callback(resp);
            //   }
            // });

            NatsController.publishEvent("user.activity.list", doc).then((resp) => {
                if (typeof callback === "function") {
                    callback(resp);
                }
            });
        });

        socket.on("user-presence-list", async (doc: any, callback: any) => {
            // AuthRepository.userPresenceList({
            //   ...doc,
            //   emitEvent: false,
            // }).then((resp) => {
            //   if (typeof callback === "function") {
            //     callback(resp);
            //   }
            // });

            NatsController.publishEvent("user.presence.list", {
                ...doc,
                emitEvent: false,
            }).then((resp) => {
                if (typeof callback === "function") {
                    callback(resp);
                }
            });
        });

        socket.on("nats-meet-initiate", async (doc: any, callback: any) => {
            // NatsController.publishEvent("campaign.preview.contact.list", doc).then(
            //   (resp) => {
            //     if (typeof callback === "function") {
            //       callback(resp);
            //     }
            //   }
            // );
        });

        socket.on("user-presence-update", async ({ doc }: any, callback: any) => {
            // AuthRepository.userPresenceUpdate(doc).then((resp) => {
            //   if (typeof callback === "function") {
            //     callback(resp);
            //   }
            // });

            NatsController.publishEvent("user.presence.update", doc).then((resp) => {
                if (typeof callback === "function") {
                    callback(resp);
                }
            });
        });

        socket.on(
            "save-video-transcription",
            async ({ doc }: any, callback: any) => {
                NatsController.publishEvent("user.save.video.transcription", doc).then(
                    (resp) => {
                        if (typeof callback === "function") {
                            callback(resp);
                        }
                    },
                );
            },
        );

        socket.on("notification-list", async (doc: any, callback: any) => {
            // NotificationRepository.notificationList(doc).then((resp) => {
            //   if (typeof callback === "function") {
            //     callback(resp);
            //   }
            // });

            NatsController.publishEvent("user.notification.list", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("notification-status", async (doc: any, callback: any) => {
            // NotificationRepository.notificationStatus(doc).then((resp) => {
            //   if (typeof callback === "function") {
            //     callback(resp);
            //   }
            // });

            NatsController.publishEvent("user.notification.status", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on(
            "admin-notification-status",
            async (doc: any, callback: any) => {
                NatsController.publishEvent(
                    "user.admin.notification.status",
                    doc,
                ).then((resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                });
            },
        );

        socket.on(
            "delete-notification",
            async (doc: IDeleteNotification, callback: any) => {
                // NotificationRepository.deleteNotification(doc).then((resp) => {
                //   if (typeof callback === "function") {
                //     callback(resp);
                //   }
                // });

                NatsController.publishEvent("user.notification.delete", doc).then(
                    (resp) => {
                        if (typeof callback === "function") {
                            callback(resp);
                        }
                    },
                );
            },
        );

        socket.on("department-activity-list", async (doc: any, callback: any) => {
            // AuthRepository.departmentActivityList(doc).then((resp: any) => {
            //   if (typeof callback === "function") {
            //     callback(resp);
            //   }
            // });

            NatsController.publishEvent("user.department.activity.list", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("get-inbound-sms-count-new", async (doc: any, callback: any) => {
            // AuthRepository.getInboundSMSCountNew(doc).then((resp) => {
            //   if (typeof callback === "function") {
            //     callback(resp);
            //   }
            // });

            NatsController.publishEvent("user.get.inbound.sms.count.new", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on(
            "update-inbound-sms-count-new",
            async (doc: UpdateInboundSMSCountNew, callback: any) => {
                // AuthRepository.updateInboundSMSCountNew(doc).then((resp) => {
                //   if (typeof callback === "function") {
                //     callback(resp);
                //   }
                // });

                NatsController.publishEvent(
                    "user.update.inbound.sms.count.new",
                    doc,
                ).then((resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                });
            },
        );

        socket.on("campaign-preview-contact-list", async (doc: any, callback: any) => {
            NatsController.publishEvent("callcampaign.contact.list", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-contact-details", async (doc: any, callback: any) => {
            NatsController.publishEvent("callcampaign.contact.details", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-system-events", async (doc: any, callback: any) => {
            NatsController.publishEvent("callcampaign.system.events", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-random-contact", async (doc: any, callback: any) => {
            NatsController.publishEvent("callcampaign.random.contact", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-agent-activity-action", async (doc: any, callback: any) => {
            NatsController.publishEvent(
                "callcampaign.agent.activity.action",
                doc,
            ).then((resp) => {
                if (typeof callback === "function") {
                    callback(resp);
                }
            });
        });

        socket.on("campaign-skip-lead", async (doc: any, callback: any) => {
            NatsController.publishEvent("callcampaign.skip.lead", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-event-logs", async (doc: any, callback: any) => {
            NatsController.publishEvent("callcampaign.event.logs", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-lead-wrap", async (doc: any, callback: any) => {
            NatsController.publishEvent("callcampaign.lead.wrap", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on(
            "meeting-participant-user-insert",
            async (doc: any, callback: any) => {
                NatsController.publishEvent(
                    "user.meeting.participant.user.insert",
                    doc,
                ).then((resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                });
            },
        );

        socket.on("call-queue-monitoring", async (doc: any, callback: any) => {
            NatsController.publishEvent("user.call.queue.monitoring", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-event-logs", async (doc: any, callback: any) => {
            NatsController.publishEvent("user.campaign.event.logs", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-running-members", async (doc: any, callback: any) => {
            NatsController.publishEvent("user.campaign.running.members", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-live-calls", async (doc: any, callback: any) => {
            doc = { ...doc, socketId: socket.id };

            NatsController.publishEvent("callcampaign.live.call", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                    // campaign-api answers from the `live_calls` collection, which
                    // nothing writes (0 rows in every database, 10 Sep 2026), so its
                    // result is always []. Ask the call manager for the calls it is
                    // tracking on the switch and re-emit the same event with them.
                    // This runs after campaign-api's own emit (same NATS connection,
                    // in-order delivery), so the fuller list is the one that lands.
                    SocketController.emitSwitchLiveCalls(socket, doc, resp);
                },
            );

            NatsController.publishEvent("callcampaign.active.list", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );

            NatsController.publishEvent("callcampaign.call.flow.funnel", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );

            NatsController.publishEvent("callcampaign.agent.data", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );

            NatsController.publishEvent("user.campaign.live.call", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        socket.on("campaign-ai-live-wallboard", async (doc: any, callback: any) => {
            doc = { ...doc, socketId: socket.id };

            NatsController.publishEvent("callcampaign.ai.live.call", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );

            NatsController.publishEvent("callcampaign.ai.agent.data", doc).then(
                (resp) => {
                    if (typeof callback === "function") {
                        callback(resp);
                    }
                },
            );
        });

        // socket.on("dialer-phone-info", async (doc:any, callback) => {
        //   ContactController.dialerContactValidate(doc).t en((resp) => {
        //     if (typeof callback === "function") {
        //       callback(resp);
        //     }
        //   });
        // });

        // socket.on("phone-info", async (doc:any, callback) => {
        //   ContactController.contactValidate(doc).then((resp) => {
        //     if (typeof callback === "function") {
        //       callback(resp);
        //     }
        //   });
        // });

        // socket.on("contact-detail", async (doc:any, callback) => {
        //   ContactController.contactDetail(doc).then((resp) => {
        //     if (typeof callback === "function") {
        //       callback(resp);
        //     }
        //   });
        // });

        // socket.on("contact-activity", async (doc:any, callback) => {
        //   ContactController.contactActivityList(doc).then((resp) => {
        //     if (typeof callback === "function") {
        //       callback(resp);
        //     }
        //   });
        // });

        // socket.on("contact-note", async (doc:any, callback) => {
        //   ContactController.contactActivityNote(doc).then((resp) => {
        //     if (typeof callback === "function") {
        //       callback(resp);
        //     }
        //   });
        // });

        socket.on("disconnect", () => {
            // AuthRepository.socketDisconnectQueue({
            //   socketId: socket.id,
            // });

            console.log("SocketController ~ disconnect ~ socket.id:", socket.id);

            NatsController.publishEvent("user.disconnect", {
                socketId: socket.id,
            });
        });
    }

    public static emitSocket(socket: any, emitter: any, data: any) {
        if (!socket) {
            console.warn(`SocketController ~ emitSocket skipped because socket target is empty for emitter ${emitter}`);
            return;
        }
        socket.emit(emitter, data);
    }

    /** Rows for the live dashboard from esl-manager's tracked calls (see above). */
    public static async emitSwitchLiveCalls(socket: any, doc: any, campaignResp: any) {
        try {
            const domain = String(socket?.user?.domain || doc?.domain || "").trim();
            if (!domain) return;
            const snap: any = await NatsController.publishEvent("callcenter.live.snapshot", { domain }, 4000);
            const rows = Array.isArray(snap?.rows) ? snap.rows : [];
            if (rows.length === 0) return;
            const summary = campaignResp?.data?.result?.summary ?? campaignResp?.data?.summary ?? null;
            SocketController.emitSocketId(socket.id, "dash-live-calls-response", {
                success: true,
                data: {
                    message: "Success",
                    result: rows,
                    summary,
                    call_log_summary: {
                        hold_calls: rows.filter((r: any) => r?.status === "on_hold").length,
                        ongoing_calls: rows.filter((r: any) => r?.status === "answered").length,
                        ringing_calls: rows.filter((r: any) => ["ringing", "connecting"].includes(r?.status)).length,
                    },
                    source: "switch",
                    verified: Boolean(snap?.verified),
                },
            });
        } catch (error: any) {
            console.warn("SocketController ~ emitSwitchLiveCalls failed:", error?.message || error);
        }
    }

    public static emitRoom(room: any, emitter: any, data: any) {
        if (!room) {
            console.warn(`SocketController ~ emitRoom skipped because room is empty for emitter ${emitter}`);
            return;
        }
        io.to(room).emit(emitter, data);
    }

    public static emitSocketId(socketId: any, emitter: any, data: any) {
        if (!socketId) {
            console.warn(`SocketController ~ emitSocketId skipped because socketId is empty for emitter ${emitter}`);
            return;
        }
        io.to(socketId).emit(emitter, data);
    }

    public static emitAdminNotification(
        role: string,
        deliveries: any[],
        data: any,
    ) {
        for (const delivery of deliveries) {
            if (role === "GLOBAL") {
                SocketController.emitSocketId(
                    delivery?.companyDomain,
                    "admin-notification",
                    { ...data, companyUuid: delivery?.companyUuid, userUuid: null },
                );
                continue;
            }

            for (const userUuid of delivery?.userUuids ?? []) {
                SocketController.emitSocketId(
                    userUuid,
                    "admin-notification",
                    { ...data, companyUuid: delivery?.companyUuid, userUuid },
                );
            }
        }
    }

    public static authenticateConnection(doc: any): Promise<any> {
        return new Promise((resolve) => {
            console.log("SocketController ~ authenticateConnection ~ doc:", doc);
            resolve(true);
        });
    }

    public static async validateActiveConnection(): Promise<any> {
        return new Promise(async (resolve) => {
            setTimeout(async () => {
                try {
                    const sockets = await io.fetchSockets();
                    const ioActiveId = sockets.map((socket) => socket.id);

                    NatsController.publishEvent(
                        "user.validate.active.connection",
                        {
                            activeId: ioActiveId,
                        },
                        10000,
                    ).then(() => {
                        resolve({
                            status: 200,
                        });
                    });
                } catch (error) {
                    console.warn("SocketController ~ validateActiveConnection ~ error:", error);

                    resolve({
                        status: 200,
                    });
                }
            }, 1000);
        });
    }

    public static async handleQueueTask(): Promise<any> {
        return new Promise(async (resolve) => {
            try {
                NatsController.publishEvent("user.handle.queue.task", {}).then(() => {
                    resolve({
                        status: 200,
                    });
                });
            } catch (error) {
                console.error("SocketController ~ handleQueueTask ~ error:", error);

                resolve({
                    status: 200,
                });
            }
        });
    }
}
