                const req = request.auth;
                const requestedData = request.body;
                /* MCM_D7_QUEUE_DELETE_CLEANUP_V1: empty the slots that named this queue FIRST, then delete it. */
                const d7Cleanup = require("../../services/QueueReferenceCleanup");
                const d7QueueId = String((requestedData === null || requestedData === void 0 ? void 0 : requestedData.uuid) !== null && (requestedData === null || requestedData === void 0 ? void 0 : requestedData.uuid) !== void 0 ? requestedData.uuid : "").trim();
                const d7Report = yield d7Cleanup.cleanUpQueueReferences({
                    queueId: d7QueueId,
                    company_uuid: String((req === null || req === void 0 ? void 0 : req.company_uuid) !== null && (req === null || req === void 0 ? void 0 : req.company_uuid) !== void 0 ? req.company_uuid : ""),
                    db_name: req === null || req === void 0 ? void 0 : req.db_name,
                });
                if (require("../../helpers/queueRemoval").countCleanup(d7Report)) {
                    console.log(`removeCallQueue: emptied the slots that named queue ${d7QueueId}:`, JSON.stringify(d7Report));
                }
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/delete", "DELETE", requestedData, // Data if it's a POST request
                req);
