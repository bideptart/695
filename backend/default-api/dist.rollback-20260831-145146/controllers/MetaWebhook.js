"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.receiveWebhook = exports.verifyWebhook = void 0;
/*
 Meta webhook verification
*/
const verifyWebhook = (req, res) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    //return res.status(200).send(challenge);
    const body = req.body;
    console.log("🚀 ~ verifyWebhook ~ Meta Event ~ body:", body);
    if (body.object === "whatsapp_business_account") {
        const entry = body.entry;
        for (const item of entry) {
            const changes = item.changes;
            console.log("🚀 ~ verifyWebhook ~ Meta Event ~ changes:", changes);
        }
    }
    // if (
    //   mode === "subscribe" &&
    //   token === metaConfig.webhookVerifyToken
    // ) {
    //   return res.status(200).send(challenge);
    // }
    //res.sendStatus(403);
};
exports.verifyWebhook = verifyWebhook;
/*
 Receive events
*/
const receiveWebhook = (req, res) => {
    const body = req.body;
    if (body.object === "whatsapp_business_account") {
        const entry = body.entry;
        for (const item of entry) {
            const changes = item.changes;
            console.log("🚀 ~ receiveWebhook ~ Meta Event ~ changes:", changes);
        }
    }
    res.sendStatus(200);
};
exports.receiveWebhook = receiveWebhook;
