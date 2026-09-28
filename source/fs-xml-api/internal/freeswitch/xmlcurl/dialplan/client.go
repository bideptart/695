package dialplan

import (
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) clientXML(clientInfo datastore.ClientInfoData, dp datastore.DialplanParams) []datastore.ActionXML {

	// Pre-allocate with reasonable capacity
	a := make([]datastore.ActionXML, 0, 8)

	// Check operational hours (custom routing, office hours, after-hours)
	if isOpen, actions := d.checkOperationalHours(clientInfo.ClientSettings.OperationalHours, dp.Domain); !isOpen {
		return append(a, actions...)
	}

	// Batch initial setup actions
	a = append(a,
		d.addSetAction("set", "forward_type=QUEUE"),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", clientInfo.Uuid)),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", clientInfo.Name)),
	)

	// Handle Media Greetings
	if clientInfo.ClientSettings.Media.Welcome.Enabled {
		mu := d.getLocalMediaPath(clientInfo.CompanyUuid, clientInfo.ClientSettings.Media.Welcome.Value)
		a = append(a, d.callTypeDialplanXML("PLAYMESSAGE", mu, clientInfo.Domain)...)
	}
	if clientInfo.ClientSettings.Media.Hold.Enabled {
		mu := d.getLocalMediaPath(clientInfo.CompanyUuid, clientInfo.ClientSettings.Media.Hold.Value)
		a = append(a,
			d.addSetAction("set", fmt.Sprintf("cc_hold_music=%s", mu)),
			d.addSetAction("set", fmt.Sprintf("cc_moh_override=%s", mu)),
			d.addSetAction("set", fmt.Sprintf("hold_music=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_hold_music=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_moh_override=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("hold_music=%s", mu)),
		)
	}
	if clientInfo.ClientSettings.Media.Waiting.Enabled {
		mu := d.getLocalMediaPath(clientInfo.CompanyUuid, clientInfo.ClientSettings.Media.Waiting.Value)
		a = append(a,
			d.addSetAction("set", fmt.Sprintf("cc_waiting_media=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_waiting_media=%s", mu)),
		)
	}
	if clientInfo.ClientSettings.Media.NoAgentAvailable.Enabled {
		mu := d.getLocalMediaPath(clientInfo.CompanyUuid, clientInfo.ClientSettings.Media.NoAgentAvailable.Value)
		a = append(a,
			d.addSetAction("set", fmt.Sprintf("cc_no_agent_available_media=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_no_agent_available_media=%s", mu)),
		)
	}
	if clientInfo.ClientSettings.Media.AllAgentBusy.Enabled {
		mu := d.getLocalMediaPath(clientInfo.CompanyUuid, clientInfo.ClientSettings.Media.AllAgentBusy.Value)
		a = append(a,
			d.addSetAction("set", fmt.Sprintf("cc_all_agent_busy_media=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_all_agent_busy_media=%s", mu)),
		)
	}

	// Determine recording settings efficiently
	autorecordCall := dp.AutoRecord == "true" ||
		(clientInfo.ClientSettings.Recording.Automatic.Enabled &&
			(clientInfo.ClientSettings.Recording.Automatic.Value == "all" || clientInfo.ClientSettings.Recording.Automatic.Value == "incoming"))

	dynamicrecordCall := dp.DynamicRecord == "true" || clientInfo.ClientSettings.Recording.OnDemand.Enabled
	playRecordingAlert := dp.AutoRecord != "true"

	// Display number setting
	if len(dp.EffectiveCallerIDNumber) > 6 {
		a = append(a, d.callerFormatter(clientInfo.ClientSettings.DisplayNumber, strings.TrimPrefix(dp.EffectiveCallerIDNumber, dp.DialPrefix), dp)...)
	}

	a = append(a, d.recordingXML(autorecordCall, dynamicrecordCall, dp.Uuid, "Inbound", playRecordingAlert && !autorecordCall)...)

	a = append(a, d.addSetAction("flush_dtmf", ""))
	a = append(a, d.addSetAction("unset", "digits_dialed"))
	a = append(a, d.addSetAction("set", "sip_h_X-Queue="+clientInfo.Uuid))
	// a = append(a, d.addSetAction("set", "sip_h_X-cid=${cut(${sip_call_id},@,1)}"))

	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_queue_name=%s", clientInfo.Name)))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_queue_exten=%s", clientInfo.Exten)))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_queue_skills=%s", strings.Join(clientInfo.ClientSettings.Skills, ","))))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_ring_strategy=%s", clientInfo.ClientSettings.RingStrategy.Value)))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_queue_timeout=%s", clientInfo.ClientSettings.RingStrategy.MaxWaitTime.QueueTimeout)))

	// Set wrap-up time for agents (default 15 seconds if not configured)
	// This will be consumed by Lua script for setting wrapup timer in ESL Manager
	wrapupTime := 15
	if clientInfo.ClientSettings.WrapUpTime > 0 {
		wrapupTime = clientInfo.ClientSettings.WrapUpTime
	}
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_wrapup_time=%d", wrapupTime)))

	a = append(a, d.addSetAction("set", "cc_export_vars=sip_h_X-Queue,sip_h_X-Record,sip_h_X-RecordDynamic,sip_h_X-ForwardType,sip_h_X-ForwardName,sip_h_X-ForwardValue,sip_h_X-DID,sip_h_X-Domain,sip_h_X-CampaignType,sip_h_X-CampaignUuid,sip_h_X-ContactUuid,sip_h_X-CampaignNumberUuid,sip_h_X-ContactNumber,sip_h_X-originalNumber,sip_h_X-ContactName,sip_h_X-Transcript,cc_hold_music,cc_moh_override,hold_music,cc_waiting_media,cc_no_agent_available_media,cc_all_agent_busy_media,cc_queue_skills,cc_selected_skill"))

	// Transcription setting
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-Transcript=%t", clientInfo.ClientSettings.Transcription)))
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-SentimentMonitor=%t", clientInfo.ClientSettings.AiCallMonitoring)))

	// Execute Lua-based queue handler instead of built-in callcenter
	a = append(a, datastore.ActionXML{
		Application: "lua",
		Data:        "/etc/freeswitch/scripts/callcenter-queue.lua",
	})

	a = append(a, d.callTypeDialplanXML(clientInfo.ClientSettings.RingStrategy.MaxWaitTime.AfterMaxWaitTime.Type, clientInfo.ClientSettings.RingStrategy.MaxWaitTime.AfterMaxWaitTime.Value, dp.Domain)...)
	return a
}
