"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyWebhook = void 0;
const metaConfig_1 = require("../config/metaConfig");
const verifyWebhook = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (req.method === "GET") {
        const tenantId = typeof req.query.tenantId === "string"
            ? req.query.tenantId
            : typeof req.query.company_uuid === "string"
                ? req.query.company_uuid
                : null;
        const websiteUuid = typeof req.query.website_uuid === "string"
            ? req.query.website_uuid
            : null;
        const runtimeMetaConfig = yield (0, metaConfig_1.getMetaConfig)(tenantId, websiteUuid);
        if (mode === "subscribe" &&
            token === runtimeMetaConfig.webhookVerifyToken &&
            typeof challenge === "string") {
            return res.status(200).send(challenge);
        }
        return res.sendStatus(403);
    }
    const body = req.body || {};
    const entries = Array.isArray(body.entry) ? body.entry : [];
    console.log("[MetaWebhook] Event received", {
        object: body.object,
        entries: entries.length,
    });
    for (const item of entries) {
        const changes = Array.isArray(item === null || item === void 0 ? void 0 : item.changes) ? item.changes : [];
        console.log("[MetaWebhook] Changes received", {
            entryId: (item === null || item === void 0 ? void 0 : item.id) || null,
            count: changes.length,
        });
    }
    return res.sendStatus(200);
});
exports.verifyWebhook = verifyWebhook;
