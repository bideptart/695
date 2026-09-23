                const req = request.auth;
                const requestedData = request.body;
                const campaignApiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("queue/delete", "DELETE", requestedData, // Data if it's a POST request
                req);
