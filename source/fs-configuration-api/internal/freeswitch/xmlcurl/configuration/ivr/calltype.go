package ivr

import (
	"fmt"
	"strings"
)

// callType converts a call forward type and value into the appropriate FreeSWITCH dialplan action.
// It supports various call types including department transfers, IVR routing, extension calls,
// number routing, voicemail, messages/greetings, and hangup actions.
// Parameters:
//   - ft: forward type (DEPARTMENT, IVR, EXTENSION, NUMBER, VOICEMAIL, MESSAGE, GREETING, HANGUP)
//   - fv: forward value (destination for the call)
//   - domain: the domain context for the call
//   - timeout: timeout value for execute_extension actions
//   - digit: the DTMF digit pressed by the user (for CDR logging)
//
// Returns the FreeSWITCH dialplan action string with DTMF export logging, or empty string for unknown types.
func (ivr Ivr) callType(ft string, fv string, domain string, timeout string, digit string, forwardName string) string {
	forwardType := strings.ToUpper(ft)
	forwardValue := fv

	if forwardName == "" {
		forwardName = fv
	}
	// Escape single quotes because values are wrapped in single quotes below.
	forwardName = strings.ReplaceAll(forwardName, "'", "\\'")
	forwardType = strings.ReplaceAll(forwardType, "'", "\\'")
	forwardValue = strings.ReplaceAll(forwardValue, "'", "\\'")

	switch forwardType {
	case "DEPARTMENT":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',transfer:'%s XML department' inline",
			digit, forwardName, forwardType, forwardValue, fv,
		)

	case "IVR":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',transfer:'%s XML ivr' inline",
			digit, forwardName, forwardType, forwardValue, fv,
		)

	case "QUEUE":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',transfer:'%s XML queue' inline",
			digit, forwardName, forwardType, forwardValue, fv,
		)

	case "EXTENSION":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',set:call_timeout=%s,transfer:'%s XML extension' inline",
			digit, forwardName, forwardType, forwardValue, timeout, fv,
		)

	case "NUMBER", "PHONE":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',set:call_timeout=%s,transfer:'%s XML number' inline",
			digit, forwardName, forwardType, forwardValue, timeout, fv,
		)

	case "VOICEMAIL":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',transfer:'%s XML voicemail' inline",
			digit, forwardName, forwardType, forwardValue, fv,
		)

	case "CALLBACK":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',transfer:'%s XML ai' inline",
			digit, "schedule", "AI", forwardValue, forwardValue,
		)

	case "MESSAGE", "GREETING":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',transfer:'%s XML message' inline",
			digit, forwardName, forwardType, forwardValue, fv,
		)

	case "HANGUP":
		return fmt.Sprintf(
			"execute_extension export:ivr_digit_pressed=%s,export:forward_name='%s',export:sip_h_X-ForwardType='%s',export:sip_h_X-ForwardValue='%s',hangup:'' inline",
			digit, forwardName, forwardType, forwardValue,
		)

	default:
		return ""
	}
}
