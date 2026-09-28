package dialplan

import (
	"fmt"
	"strconv"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

type outboundRequest struct {
	channelID string
	calltype  string //{'L','O'}
	number    string
}

func (d Dialplan) commonOutXML(outboundRequest outboundRequest, domain string, timeout string) []datastore.ActionXML {
	// Pre-build the actions slice with an estimated capacity to avoid repeated reallocations
	actions := make([]datastore.ActionXML, 0, 12)

	// Core actions (batched)
	actions = append(actions,
		datastore.ActionXML{Application: "clear_digit_action", Data: "all"},
		datastore.ActionXML{Application: "export", Data: "bind_digit_digit_timeout=200"},
		datastore.ActionXML{Application: "export", Data: "record_append=true"},
		datastore.ActionXML{Application: "export", Data: "recording_follow_transfer=true"},
		datastore.ActionXML{Application: "export", Data: fmt.Sprintf("call_record_file=%s.wav", outboundRequest.channelID)},
	)

	// Parse timeout once and set with fallback
	t, _ := strconv.Atoi(timeout)
	if t <= 0 {
		t = DefaultCallOutTimeout
	}
	actions = append(actions, datastore.ActionXML{Application: "set", Data: fmt.Sprintf("call_timeout=%d", t)})

	// Remaining actions
	actions = append(actions,
		datastore.ActionXML{Application: "export", Data: "continue_on_fail=true"},
		// keep left part of call-id before @ for consistency with other dialplans
		datastore.ActionXML{Application: "export", Data: "sip_h_X-cid=${sip_call_id}"},
		datastore.ActionXML{Application: "set", Data: "hangup_after_bridge=true"},
		datastore.ActionXML{Application: "set", Data: "session_in_hangup_hook=true"},
	)

	return actions
}

func (d Dialplan) outbound(channelID string, number string) (outboundRequest, bool) {
	r := outboundRequest{
		channelID: channelID,
	}
	if strings.HasPrefix(number, "*89") {
		r.calltype = "I"
		r.number = strings.TrimPrefix(number, "*89")
		return r, true
	} else if strings.HasPrefix(number, "*88") {
		r.calltype = "T"
		r.number = strings.TrimPrefix(number, "*88")
		return r, true
	} else if strings.HasPrefix(number, "*87") {
		r.calltype = "L"
		r.number = strings.TrimPrefix(number, "*87")
		return r, true
	} else if strings.HasPrefix(number, "*86") {
		r.calltype = "W"
		r.number = strings.TrimPrefix(number, "*86")
		return r, true
	}

	r.number = d.numberRegex.ReplaceAllString(number, "")
	if len(number) > 8 {
		r.calltype = "O"
	} else {
		r.calltype = "U"
	}
	return r, true
}
