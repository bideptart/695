package dialplan

import (
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) aiXML(aiInfo datastore.AIReceptionist, dp datastore.DialplanParams) []datastore.ActionXML {
	a := make([]datastore.ActionXML, 0, 10)

	a = append(a,
		d.addSetAction("set", "forward_type=AI"),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", aiInfo.AgentName)),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", aiInfo.AgentUuid)),
		d.addSetAction("set", fmt.Sprintf("ai_agent_id=%s", aiInfo.AgentUuid)),
		d.addSetAction("set", fmt.Sprintf("ai_agent_name=%s", aiInfo.AgentName)),
		d.addSetAction("set", fmt.Sprintf("ai_user_id=%s", aiInfo.AIUserID.String)),
		d.addSetAction("set", fmt.Sprintf("ai_api_key=%s", aiInfo.APIKey.String)),
		d.addSetAction("set", fmt.Sprintf("ai_language=%s", aiInfo.Language)),
		d.addSetAction("set", fmt.Sprintf("ai_agent_voice=%s", aiInfo.AgentVoice)),
		d.addSetAction("set", fmt.Sprintf("agent_extension=%s", aiInfo.AgentUuid)),
		d.addSetAction("set", fmt.Sprintf("agent_name=%s", aiInfo.AgentName)),
		d.addSetAction("set", fmt.Sprintf("cc_agent_display_name=%s", aiInfo.AgentName)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-CompanyUuid=%s", aiInfo.CompanyUuid)),
		d.addSetAction("set", fmt.Sprintf("sip_h_X-AIAgentId=%s", aiInfo.AgentUuid)),
		d.addSetAction("set", fmt.Sprintf("sip_h_X-AIKey=%s", aiInfo.APIKey.String)),
		d.addSetAction("set", fmt.Sprintf("sip_h_X-AiSessionId=%s", dp.ChannelID)),
		d.addSetAction("set", fmt.Sprintf("sip_h_X-AiAction=talk")),
		// d.addSetAction("set", fmt.Sprintf("sip_h_X-ReferAfterAmd=%s", "sip:tauseef@domain.com")),
	)
	if dp.ForwardName == "schedule" {
		a = append(a, d.addSetAction("set", fmt.Sprintf("sip_h_X-CompanyUuid=%s", aiInfo.CompanyUuid)))
		a = append(a, d.addSetAction("set", fmt.Sprintf("sip_h_X-IVRUuid=%s", dp.ForwardValue)))
		a = append(a, d.addSetAction("set", fmt.Sprintf("sip_h_X-AiAction=schedule")))
		if strings.Contains(d.baseDomain, "mycountrymobile") {
			aiInfo.AgentUuid = "scheduleCall"
		}
	} else {
		a = append(a, d.addSetAction("set", fmt.Sprintf("sip_h_X-AiAction=talk")))
	}

	a = append(a, d.addSetAction("flush_dtmf", ""))
	a = append(a, d.addSetAction("unset", "digits_dialed"))
	// a = append(a, datastore.ActionXML{
	// 	Application: "lua",
	// 	Data:        "/etc/freeswitch/scripts/ai.lua",
	// })
	if strings.ToLower(aiInfo.Status.String) == "active" {
		if strings.Contains(dp.Domain, "ucaas") {
			a = append(a, d.addSetAction("bridge", fmt.Sprintf(
				"[^^:$${x_sip_outbound}:leg_timeout=%d:absolute_codec_string=%s]sofia/internal/%s%s@%s;fs_path=sip:${distributor sipcore ${sofia profile internal gwlist down}}",
				DefaultCallTimeout, "pcmu,opus,gsm", "", d.aiExtension, d.aiUrl,
			)))
			a = append(a, d.callTypeDialplanXML(aiInfo.ForwardCallAction.CallAction.OfficeHourAction.Type, aiInfo.ForwardCallAction.CallAction.OfficeHourAction.Value, dp.Domain)...)
		} else {
			a = append(a, d.addSetAction("bridge", fmt.Sprintf(
				"[^^:$${x_sip_outbound}:leg_timeout=%d:absolute_codec_string=%s]sofia/internal/%s%s@%s;fs_path=sip:${distributor sipcore ${sofia profile internal gwlist down}}",
				DefaultCallTimeout, "pcmu,opus,gsm", "", aiInfo.AgentUuid, d.aiUrl,
			)))
			if dp.ForwardName == "schedule" {
				a = append(a, d.addSetAction("hangup", ""))
			}
		}
	}
	return a
}
