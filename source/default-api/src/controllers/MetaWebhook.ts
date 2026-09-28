import { Request, Response } from "express";
import { getMetaConfig } from "../config/metaConfig";

export const verifyWebhook = async (req: Request, res: Response) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];

    if (req.method === "GET") {
        const tenantId =
            typeof req.query.tenantId === "string"
                ? req.query.tenantId
                : typeof req.query.company_uuid === "string"
                    ? req.query.company_uuid
                    : null;
        const websiteUuid =
            typeof req.query.website_uuid === "string"
                ? req.query.website_uuid
                : null;
        const runtimeMetaConfig = await getMetaConfig(tenantId, websiteUuid);

        if (
            mode === "subscribe" &&
            token === runtimeMetaConfig.webhookVerifyToken &&
            typeof challenge === "string"
        ) {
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
        const changes = Array.isArray(item?.changes) ? item.changes : [];
        console.log("[MetaWebhook] Changes received", {
            entryId: item?.id || null,
            count: changes.length,
        });
    }

    return res.sendStatus(200);
};
