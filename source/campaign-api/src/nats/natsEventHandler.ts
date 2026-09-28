import { CampaignSocketController } from "@/controllers/CampaignSocketController";
import { QueueController } from "@/controllers/QueueController";
import { LiveCallRepository } from "@/repositories/LiveCallRepository";

let campaignSocket = new CampaignSocketController();
let queueController = new QueueController();

export class NatsEventUtils {
    static sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    static natsEventHandlerMap(subject: string) {
        const handlerMap: Record<string, Function> = {
            "callcampaign.contact.list": campaignSocket.campaignPreviewContactList,
            "callcampaign.random.contact": campaignSocket.campaignRandomLead,
            "callcampaign.contact.details": campaignSocket.campaignContactDetails,
            "callcampaign.system.events": campaignSocket.systemPredictiveLeadRequest,
            "callcampaign.agent.activity.action": campaignSocket.saveCampaignAgentActivity,
            "callcampaign.skip.lead": campaignSocket.campaignSkipLead,
            "callcampaign.event.logs": campaignSocket.campaignEventLogs,
            "callcampaign.lead.wrap": campaignSocket.campaignLeadWrap,
            "callcampaign.queue.agent.status": queueController.queueAgentStatus,

            /** Live Call Events (start) **/
            "callcampaign.live.call": LiveCallRepository.liveCallList,
            "callcampaign.active.list": LiveCallRepository.activeCampaignList,
            "callcampaign.call.flow.funnel": LiveCallRepository.campaignCallFlowFunnel,
            "callcampaign.agent.data": LiveCallRepository.campaignAgentData,
            "callcampaign.ai.live.call": LiveCallRepository.campaignAiLiveCall,
            "callcampaign.ai.agent.data": LiveCallRepository.campaignAiAgentData,
            /** Live Call Events (end) **/

            "callcampaign.agent.call.completed": campaignSocket.agentCallCompleted,
        };

        return handlerMap[subject];
    }
}
