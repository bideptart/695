package dialplan

import (
	"fmt"
	"strconv"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

// Device type mapping for better performance - declared as package-level constant
var deviceTypeMap = map[string]string{
	"web":  "_web",
	"pstn": "_hw",
}

func (d Dialplan) extenXML(dp datastore.DialplanParams, callerInfo datastore.UserInfo) []datastore.ActionXML {
	// Pre-allocate with reasonable capacity
	a := make([]datastore.ActionXML, 0, 8)

	// Batch initial setup actions
	a = append(a,
		d.addSetAction("unset", "sip_h_X-Outbound"),
		d.addSetAction("set", "hangup_after_bridge=true"),
		d.addSetAction("set", "forward_type=EXTENSION"),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", dp.DestinationNumber)),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", strings.TrimSpace(callerInfo.Name))),
	)
	callerID, _, _ := strings.Cut(dp.EffectiveCallerIDNumber, "_")
	// Handle Display number setting
	if len(callerID) > 6 && !strings.Contains(dp.EffectiveCallerIDNumber, "0000000") {
		a = append(a, d.callerFormatter(callerInfo.UserSetting.DisplayNumber, dp.EffectiveCallerIDNumber, dp)...)
	}

	// Handle call forwarding
	if callerInfo.CallSetting.ForwardCalls.Enabled {
		return d.handleForwarding(dp, callerInfo, a)
	}

	// Handle Do Not Disturb (DND)
	if callerInfo.CallSetting.Dnd || callerInfo.SocketStatus.String == "dnd" || ((callerInfo.SocketStatus.String == "busy" || callerInfo.SocketStatus.String == "dnd") && len(dp.EffectiveCallerIDNumber) < 6) {
		return d.handleDND(dp, callerInfo, a)
	}

	// Check operational hours (custom routing, office hours, after-hours)
	if isOpen, actions := d.checkOperationalHours(callerInfo.UserSetting.OperationalHours, dp.Domain); !isOpen {
		// Special handling for voicemail loop prevention
		if callerInfo.UserSetting.OperationalHours.AfterHourAction.Type == "VOICEMAIL" &&
			dp.DestinationNumber == callerInfo.UserSetting.OperationalHours.AfterHourAction.Value {
			// Forward to my voicemail if after hour action is voicemail
			// and destination number is same as after hour action value
			// to avoid voicemail loop
			a = append(a, actions[:len(actions)-1]...) // exclude the default action
			a = append(a, d.handleVoicemail(dp, callerInfo)...)
			a = append(a, d.callTypeDialplanXML(callerInfo.UserSetting.OperationalHours.AfterHourAction.Type, callerInfo.UserSetting.OperationalHours.AfterHourAction.Value, dp.Domain)...)
			return a
		}
		return append(a, actions...)
	}

	// Handle Greetings
	a = append(a, d.handleGreetings(dp, callerInfo)...)

	// Check for automatic call recording
	// Add call recording if already not started
	autorecordCall := false
	dynamicrecordCall := false
	playRecordingAlert := false

	if dp.AutoRecord == "true" && len(callerID) > 6 && !strings.Contains(dp.EffectiveCallerIDNumber, "0000000") {
		autorecordCall = true
	} else {
		autorecordCall = ((callerInfo.UserSetting.Recording.Automatic.Enabled && (callerInfo.UserSetting.Recording.Automatic.Value == "all" || callerInfo.UserSetting.Recording.Automatic.Value == "incoming")) || dp.AutoRecord == "true") && len(callerID) > 6
		if autorecordCall {
			playRecordingAlert = true
			dp.AutoRecord = "true"
		}
	}
	if dp.DynamicRecord == "true" || callerInfo.UserSetting.Recording.OnDemand.Enabled {
		dynamicrecordCall = true
	}

	a = append(a, d.recordingXML(autorecordCall, dynamicrecordCall, dp.Uuid, "Inbound", playRecordingAlert)...)

	// Transcription setting
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-Transcript=%t", callerInfo.UserSetting.Transcription)))
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-SentimentMonitor=%t", callerInfo.UserSetting.AiCallMonitoring)))

	// Handle Device Ring
	a = append(a, d.devicesRingXML(callerInfo.CallSetting.IncomingCalls.DeviceOptions, callerInfo.CallSetting.IncomingCalls.Type, dp)...)

	// Handle Voicemail or Failover
	if callerInfo.CallSetting.IncomingCalls.FailOver.Type == "VOICEMAIL" && dp.DestinationNumber == callerInfo.CallSetting.IncomingCalls.FailOver.Value {
		a = append(a, d.handleVoicemail(dp, callerInfo)...)
		a = append(a, d.callTypeDialplanXML(callerInfo.CallSetting.IncomingCalls.FailOver.Type, callerInfo.CallSetting.IncomingCalls.FailOver.Value, dp.Domain)...)
	} else {
		a = append(a, d.callTypeDialplanXML(callerInfo.CallSetting.IncomingCalls.FailOver.Type, callerInfo.CallSetting.IncomingCalls.FailOver.Value, dp.Domain)...)
	}
	return a
}

// Handles Call Forwarding
func (d Dialplan) handleForwarding(dp datastore.DialplanParams, callerInfo datastore.UserInfo, actions []datastore.ActionXML) []datastore.ActionXML {
	actions = append(actions, d.addSetAction("set", fmt.Sprintf("sip_from_user=%s", callerInfo.Exten)))
	actions = append(actions, d.addSetAction("set", "DIALSTATUS=Forward Enabled"))
	if callerInfo.CallSetting.ForwardCalls.Type == PHONE {
		actions = append(actions, d.addSetAction("set", fmt.Sprintf("accountcode=%s", callerInfo.Uuid)))
	}
	actions = append(actions, d.callTypeDialplanXML(callerInfo.CallSetting.ForwardCalls.Type, callerInfo.CallSetting.ForwardCalls.Value, dp.Domain)...)

	return actions
}

// Handles Do Not Disturb (DND)
func (d Dialplan) handleDND(dp datastore.DialplanParams, callerInfo datastore.UserInfo, actions []datastore.ActionXML) []datastore.ActionXML {
	actions = append(actions, d.addSetAction("set", "DIALSTATUS=DND Enabled"))
	actions = append(actions, d.callTypeDialplanXML(callerInfo.CallSetting.IncomingCalls.FailOver.Type, callerInfo.CallSetting.IncomingCalls.FailOver.Value, dp.Domain)...)
	return actions
}

// Handles Greetings (Welcome & On-Hold Music)
func (d Dialplan) handleGreetings(dp datastore.DialplanParams, callerInfo datastore.UserInfo) []datastore.ActionXML {
	var actions []datastore.ActionXML

	// Welcome Greeting
	if callerInfo.Media.Welcome.Enabled {
		mu := d.getLocalMediaPath(dp.CompanyUuid, callerInfo.Media.Welcome.Value)
		actions = append(actions, d.callTypeDialplanXML("PLAYMESSAGE", mu, dp.Domain)...)
	}

	// On-Hold Music
	if callerInfo.Media.Hold.Enabled {
		mu := d.getLocalMediaPath(dp.CompanyUuid, callerInfo.Media.Hold.Value)
		actions = append(actions, d.addSetAction("ring_ready", ""))
		actions = append(actions, d.addSetAction("export", fmt.Sprintf("hold_music=%s", mu)))
	}

	return actions
}

// Handles Voicemail Processing
func (d Dialplan) handleVoicemail(dp datastore.DialplanParams, callerInfo datastore.UserInfo) []datastore.ActionXML {
	var actions []datastore.ActionXML
	if callerInfo.Media.Voicemail.Enabled {
		actions = append(actions, d.addSetAction("export", fmt.Sprintf("vm_greeting=%s", callerInfo.Media.Voicemail.Value)))
	} else {
		actions = append(actions, d.addSetAction("export", "vm_greeting=DEFAULT"))
	}
	return actions
}

func (d Dialplan) devicesRingXML(devices []datastore.DeviceOptions, mode string, dp datastore.DialplanParams) []datastore.ActionXML {
	var actions []datastore.ActionXML
	var bridgeTargets []string
	var eligibleTargets int

	actions = append(actions, d.addSetAction("set", "originate_continue_on_timeout=true"),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-AIAgentId=%s", dp.AiAgentId)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-AIKey=%s", dp.AiKey)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-AiSessionId=%s", dp.AiSessionId)))

	for _, p := range devices {
		if !p.Status {
			continue
		}
		timeout, _ := strconv.Atoi(p.Timeout)
		if timeout > 200 {
			timeout = 30
		}
		deviceType := deviceTypeMap[p.Type] // Default to empty string if not found
		if !d.shouldIncludeExtensionDevice(p.Value, deviceType, dp.Domain) {
			continue
		}
		device := d.buildDeviceEntry("EXTENSION", p.Name, p.Value, timeout, dp, p.Value, deviceType)
		eligibleTargets++
		if mode == "sequential" {
			actions = append(actions, d.bridgeViaLua(device)...)
		} else {
			bridgeTargets = append(bridgeTargets, device)
		}
	}

	if mode == "simultaneously" && len(bridgeTargets) > 0 {
		actions = append(actions, d.bridgeViaLua(strings.Join(bridgeTargets, ":_:"))...)
	}
	if eligibleTargets == 0 {
		actions = append(actions, d.addSetAction("set", "DIALSTATUS=UNAVAILABLE"))
	}
	return actions
}

func (d Dialplan) bridgeViaLua(dialstring string) []datastore.ActionXML {
	return []datastore.ActionXML{
		d.addSetAction("set", fmt.Sprintf("mcm_bridge_dialstring=%s", dialstring)),
		{
			Application: "lua",
			Data:        "/etc/freeswitch/scripts/bridge_with_status.lua",
		},
	}
}
