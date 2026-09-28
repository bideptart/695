package dialplan

import (
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) queueXML(queueInfo datastore.QueueInfoData, dp datastore.DialplanParams) []datastore.ActionXML {

	// Pre-allocate with reasonable capacity
	a := make([]datastore.ActionXML, 0, 8)

	// Check operational hours (custom routing, office hours, after-hours)
	if isOpen, actions := d.checkOperationalHours(queueInfo.QueueSettings.OperationalHours, dp.Domain); !isOpen {
		return append(a, actions...)
	}

	// Batch initial setup actions
	a = append(a,
		d.addSetAction("set", "forward_type=QUEUE"),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", queueInfo.Uuid)),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", queueInfo.Name)),
	)

	// Handle Media Greetings
	if queueInfo.QueueSettings.Media.Welcome.Enabled {
		mu := d.getLocalMediaPath(queueInfo.CompanyUuid, queueInfo.QueueSettings.Media.Welcome.Value)
		a = append(a, d.callTypeDialplanXML("PLAYMESSAGE", mu, queueInfo.Domain)...)
	}
	if queueInfo.QueueSettings.Media.Hold.Enabled {
		mu := d.getLocalMediaPath(queueInfo.CompanyUuid, queueInfo.QueueSettings.Media.Hold.Value)
		a = append(a,
			d.addSetAction("set", fmt.Sprintf("cc_hold_music=%s", mu)),
			d.addSetAction("set", fmt.Sprintf("cc_moh_override=%s", mu)),
			d.addSetAction("set", fmt.Sprintf("hold_music=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_hold_music=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_moh_override=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("hold_music=%s", mu)),
		)
	}
	if queueInfo.QueueSettings.Media.Waiting.Enabled {
		mu := d.getLocalMediaPath(queueInfo.CompanyUuid, queueInfo.QueueSettings.Media.Waiting.Value)
		a = append(a,
			d.addSetAction("set", fmt.Sprintf("cc_waiting_media=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_waiting_media=%s", mu)),
		)
	}
	// What an answered caller hears when no agent can take them. For a
	// dialler campaign this is the abandoned-call message the rules require:
	// who called and a number to reach, instead of the stock "no agents" file.
	if queueInfo.QueueSettings.Media.NoAgentAvailable.Enabled {
		mu := d.getLocalMediaPath(queueInfo.CompanyUuid, queueInfo.QueueSettings.Media.NoAgentAvailable.Value)
		a = append(a,
			d.addSetAction("set", fmt.Sprintf("cc_no_agent_available_media=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_no_agent_available_media=%s", mu)),
		)
	}
	if queueInfo.QueueSettings.Media.AllAgentBusy.Enabled {
		mu := d.getLocalMediaPath(queueInfo.CompanyUuid, queueInfo.QueueSettings.Media.AllAgentBusy.Value)
		a = append(a,
			d.addSetAction("set", fmt.Sprintf("cc_all_agent_busy_media=%s", mu)),
			d.addSetAction("export", fmt.Sprintf("cc_all_agent_busy_media=%s", mu)),
		)
	}
	// How long an answered caller waits for a free agent before the no-agent
	// path. The queue script's own default is 5 s; a dialler campaign sets it
	// to its abandon limit so the rule the engine counts against is the rule
	// the switch enforces.
	if queueInfo.QueueSettings.NoAgentTimeout > 0 {
		a = append(a, d.addSetAction("set", fmt.Sprintf("cc_no_agent_timeout=%d", queueInfo.QueueSettings.NoAgentTimeout)))
	}

	// Determine recording settings efficiently
	autorecordCall := dp.AutoRecord == "true" ||
		(queueInfo.QueueSettings.Recording.Automatic.Enabled &&
			(queueInfo.QueueSettings.Recording.Automatic.Value == "all" || queueInfo.QueueSettings.Recording.Automatic.Value == "incoming"))

	dynamicrecordCall := dp.DynamicRecord == "true" || queueInfo.QueueSettings.Recording.OnDemand.Enabled
	playRecordingAlert := dp.AutoRecord != "true"

	// Display number setting
	if len(dp.EffectiveCallerIDNumber) > 6 {
		a = append(a, d.callerFormatter(queueInfo.QueueSettings.DisplayNumber, strings.TrimPrefix(dp.EffectiveCallerIDNumber, dp.DialPrefix), dp)...)
	}

	a = append(a, d.recordingXML(autorecordCall, dynamicrecordCall, dp.Uuid, "Inbound", playRecordingAlert && !autorecordCall)...)

	a = append(a, d.addSetAction("flush_dtmf", ""))
	a = append(a, d.addSetAction("unset", "digits_dialed"))
	a = append(a, d.addSetAction("set", "sip_h_X-Queue="+queueInfo.Uuid))
	// a = append(a, d.addSetAction("set", "sip_h_X-cid=${cut(${sip_call_id},@,1)}"))

	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_queue_name=%s", queueInfo.Name)))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_queue_exten=%s", queueInfo.Exten)))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_queue_skills=%s", strings.Join(queueInfo.QueueSettings.Skills, ","))))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_ring_strategy=%s", queueInfo.QueueSettings.RingStrategy.Value)))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_queue_timeout=%s", queueInfo.QueueSettings.RingStrategy.MaxWaitTime.QueueTimeout)))

	// Set wrap-up time for agents (default 15 seconds if not configured)
	// This will be consumed by Lua script for setting wrapup timer in ESL Manager
	wrapupTime := 15
	if queueInfo.QueueSettings.WrapUpTime > 0 {
		wrapupTime = queueInfo.QueueSettings.WrapUpTime
	}
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_wrapup_time=%d", wrapupTime)))
	a = append(a, d.addSetAction("set", fmt.Sprintf("cc_call_timeout=%d", queueInfo.QueueSettings.MemberRingTimeout)))

	a = append(a, d.addSetAction("set", "cc_export_vars=sip_h_X-Queue,sip_h_X-Record,sip_h_X-RecordDynamic,sip_h_X-ForwardType,sip_h_X-ForwardName,sip_h_X-ForwardValue,sip_h_X-DID,sip_h_X-Domain,sip_h_X-CampaignType,sip_h_X-CampaignUuid,sip_h_X-ContactUuid,sip_h_X-CampaignNumberUuid,sip_h_X-ContactNumber,sip_h_X-originalNumber,sip_h_X-ContactName,sip_h_X-Transcript,cc_hold_music,cc_moh_override,hold_music,cc_waiting_media,cc_queue_skills,cc_selected_skill"))

	// Transcription setting
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-Transcript=%t", queueInfo.QueueSettings.Transcription)))
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-SentimentMonitor=%t", queueInfo.QueueSettings.AiCallMonitoring)))

	// Execute Lua-based queue handler instead of built-in callcenter
	a = append(a, datastore.ActionXML{
		Application: "lua",
		Data:        "/etc/freeswitch/scripts/callcenter-queue.lua",
	})

	a = append(a, d.callTypeDialplanXML(queueInfo.QueueSettings.RingStrategy.MaxWaitTime.AfterMaxWaitTime.Type, queueInfo.QueueSettings.RingStrategy.MaxWaitTime.AfterMaxWaitTime.Value, dp.Domain)...)
	return a
}
