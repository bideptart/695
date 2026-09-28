package dialplan

import (
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) recordingXML(autorecordCall bool, onDemand bool, uuid string, direction string, playRecordingAlert bool) []datastore.ActionXML {
	// Pre-allocate with estimated capacity based on typical usage
	actions := make([]datastore.ActionXML, 0, 12)

	// Batch common recording setup actions
	actions = append(actions,
		d.addSetAction("export", "media_bug_answer_req=true"),
		d.addSetAction("export", "RECORD_STEREO=true"),
		d.addSetAction("export", "record_append=true"),
		d.addSetAction("export", "flip_record_on_hold=true"),
		d.addSetAction("export", "recording_follow_transfer=true"),
		// sip header need to be exported to appear on sip header
		d.addSetAction("export", fmt.Sprintf("sip_h_X-RecordDynamic=%t", onDemand)),
		d.addSetAction("set", fmt.Sprintf("call_record_file=%s.wav", uuid)),
		d.addSetAction("set", fmt.Sprintf("call_record_path=%s", d.recordingPath)),
	)

	// Add direction-specific bind actions using helper function
	recordPath := fmt.Sprintf("%s/%s.wav", d.recordingPath, uuid)
	if direction == "Inbound" {
		actions = append(actions,
			d.addSetAction("bind_meta_app", fmt.Sprintf("2 b i lua::/etc/freeswitch/scripts/record_with_prompt.lua %s %s start", recordPath, uuid)),
			d.addSetAction("bind_meta_app", fmt.Sprintf("3 b i lua::/etc/freeswitch/scripts/record_with_prompt.lua %s %s stop", recordPath, uuid)),
		)
	} else {
		actions = append(actions,
			d.addSetAction("bind_meta_app", fmt.Sprintf("2 a i lua::/etc/freeswitch/scripts/record_with_prompt.lua %s %s start", recordPath, uuid)),
			d.addSetAction("bind_meta_app", fmt.Sprintf("3 a i lua::/etc/freeswitch/scripts/record_with_prompt.lua %s %s stop", recordPath, uuid)),
		)
	}

	if autorecordCall {
		// Bridge-based recording - starts when agent picks up
		actions = append(actions, d.addSetAction("export", "RECORD_BRIDGE_REQ=true"))
		actions = append(actions,
			d.addSetAction("record_session", recordPath),
			d.addSetAction("export", "sip_h_X-Record=true"),
		)

		if playRecordingAlert {
			actions = append(actions, d.addSetAction("export", fmt.Sprintf("execute_on_pre_bridge=playback file_string://silence_stream://2000!%s/direct/default/recording/ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3", d.httpMediaAPIAddr)))

			// actions = append(actions, d.callTypeDialplanXML("PLAYMESSAGE", fmt.Sprintf("%s/direct/default/recording/ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3", d.httpMediaAPIAddr), "")...)
		}

	}

	return actions
}
