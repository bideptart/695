package dialplan

import (
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) ivrXML(ivrInfo datastore.IVR, dp datastore.DialplanParams) []datastore.ActionXML {
	// Pre-allocate with reasonable capacity
	a := make([]datastore.ActionXML, 0, 8)

	// Check operational hours (custom routing, office hours, after-hours)
	if isOpen, actions := d.checkOperationalHours(ivrInfo.Setting.OperationalHours, dp.Domain); !isOpen {
		return append(a, actions...)
	}

	// Batch initial setup actions
	a = append(a,
		d.addSetAction("set", "forward_type=IVR"),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", ivrInfo.Uuid)),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", ivrInfo.Name)),
	)
	// Handle Greetings
	if ivrInfo.Setting.Media.Welcome.Enabled {
		a = append(a,
			d.addSetAction("set", "playback_volume=3"),
		)
		a = append(a, d.addMediaGreeting(dp.CompanyUuid, ivrInfo.Setting.Media.Welcome.Value, dp.Domain)...)
	} else {
		a = append(a, d.addSetAction("answer", "")) // answering call before IVR
	}

	// Determine recording settings efficiently
	autorecordCall := dp.AutoRecord == "true" ||
		(ivrInfo.Setting.Recording.Automatic.Enabled &&
			(ivrInfo.Setting.Recording.Automatic.Value == "all" || ivrInfo.Setting.Recording.Automatic.Value == "incoming"))

	dynamicrecordCall := dp.DynamicRecord == "true" || ivrInfo.Setting.Recording.OnDemand.Enabled
	playRecordingAlert := dp.AutoRecord != "true"

	// Display number setting
	if len(dp.EffectiveCallerIDNumber) > 6 {
		a = append(a, d.callerFormatter(ivrInfo.Setting.DisplayNumber, dp.EffectiveCallerIDNumber, dp)...)
	}

	// Transcription setting
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-Transcript=%t", ivrInfo.Setting.Transcription)))
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-SentimentMonitor=%t", ivrInfo.Setting.AiCallMonitoring)))

	a = append(a, d.recordingXML(autorecordCall, dynamicrecordCall, dp.Uuid, "Inbound", playRecordingAlert && !autorecordCall)...)
	a = append(a, d.addSetAction("flush_dtmf", ""))
	a = append(a, d.addSetAction("unset", "digits_dialed"))
	a = append(a, d.addSetAction("ivr", dp.DestinationNumber))
	return a
}
