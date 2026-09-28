package dialplan

import (
	"fmt"
	"math/rand"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func init() {
	rand.Seed(time.Now().UnixNano()) // seed RNG once
}

func randomInt(min, max int) int {
	if max <= min {
		return min
	}
	return rand.Intn(max)
}

func (d Dialplan) groupXML(groupResponse datastore.Group, dp datastore.DialplanParams) []datastore.ActionXML {
	// Pre-allocate with reasonable capacity
	a := make([]datastore.ActionXML, 0, 10)

	// Check operational hours (custom routing, office hours, after-hours)
	if isOpen, actions := d.checkOperationalHours(groupResponse.CallAction.OperationalHours, dp.Domain); !isOpen {
		return append(a, actions...)
	}

	// Forwarding details - batch append
	a = append(a,
		d.addSetAction("set", "forward_type=DEPARTMENT"),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", groupResponse.Uuid)),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", groupResponse.Name)),
		d.addSetAction("set", "hangup_after_bridge=true"),
	)

	// Recording
	recordCall := false
	dynamicrecordCall := false
	playRecordingAlert := false
	if dp.AutoRecord == "true" {
		recordCall = true
	} else {
		playRecordingAlert = true
		recordCall = ((groupResponse.CallAction.Recording.Automatic.Enabled &&
			(groupResponse.CallAction.Recording.Automatic.Value == "all" ||
				groupResponse.CallAction.Recording.Automatic.Value == "incoming")) ||
			dp.AutoRecord == "true")
	}
	if dp.DynamicRecord == "true" || groupResponse.CallAction.Recording.OnDemand.Enabled {
		dynamicrecordCall = true
	}
	a = append(a, d.recordingXML(recordCall, dynamicrecordCall, dp.Uuid, "Inbound", (playRecordingAlert && dp.AutoRecord != "true"))...)

	// Welcome message
	if groupResponse.CallAction.Media.Welcome.Value != "" {
		mu := d.getLocalMediaPath(dp.CompanyUuid, groupResponse.CallAction.Media.Welcome.Value)
		a = append(a, d.callTypeDialplanXML("PLAYMESSAGE", mu, dp.Domain)...)
	}
	// On-Hold Music
	if groupResponse.CallAction.Media.Hold.Enabled {
		mu := d.getLocalMediaPath(dp.CompanyUuid, groupResponse.CallAction.Media.Hold.Value)
		a = append(a, d.addSetAction("ring_ready", ""))
		a = append(a, d.addSetAction("export", fmt.Sprintf("hold_music=%s", mu)))
	}

	// Caller ID formatting
	a = append(a, d.callerFormatter(groupResponse.CallAction.DisplayNumber, dp.EffectiveCallerIDNumber, dp)...)

	// Transcription setting
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-Transcript=%t", groupResponse.CallAction.Transcription)))
	a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-SentimentMonitor=%t", groupResponse.CallAction.AiCallMonitoring)))

	// Member IDs (base list)
	memberIds := make([]string, 0, len(groupResponse.Members))
	for _, ut := range groupResponse.Members {
		memberIds = append(memberIds, ut.Value)
	}

	// Strategy → ordering + delimiter
	delimiter := ","
	switch groupResponse.CallAction.Strategy {
	case "ring_all":
		delimiter = ":_:"
	case "linear":
		delimiter = "|"
	case "round_robin":
		delimiter = "|"
		start := randomInt(0, len(memberIds)) // random start index
		memberIds = rotate(memberIds, start)
	case "random":
		delimiter = "|"
		shuffle(memberIds)
	default:
		delimiter = ":_:" // this helps in identifying who has pick up the call
	}

	// Build member entries in the final order
	memberEntries := make([]string, 0, len(memberIds))
	eligibleMemberIDs := make([]string, 0, len(memberIds))
	for _, id := range memberIds {
		memberEntry := d.buildMemberEntry(groupResponse, dp, id)
		if memberEntry == "" {
			continue
		}
		memberEntries = append(memberEntries, memberEntry)
		eligibleMemberIDs = append(eligibleMemberIDs, id)
	}

	if len(memberEntries) == 0 {
		a = append(a, d.addSetAction("set", "DIALSTATUS=UNAVAILABLE"))
		if groupResponse.CallAction.OfficeHour.Action.Type != "" {
			a = append(a, d.callTypeDialplanXML(
				groupResponse.CallAction.OfficeHour.Action.Type,
				groupResponse.CallAction.OfficeHour.Action.Value,
				dp.Domain,
			)...)
		}
		return a
	}

	bridgeStr := strings.Join(memberEntries, delimiter)

	// Store tried members for CDR/debugging
	a = append(a, d.addSetAction("set", fmt.Sprintf("group_members=%s", strings.Join(eligibleMemberIDs, ","))))

	// Bridge action
	a = append(a, d.bridgeViaLua(bridgeStr)...)

	// After max timeout action
	if groupResponse.CallAction.OfficeHour.Action.Type != "" {
		a = append(a, d.callTypeDialplanXML(
			groupResponse.CallAction.OfficeHour.Action.Type,
			groupResponse.CallAction.OfficeHour.Action.Value,
			dp.Domain,
		)...)
	}

	return a
}

// buildMemberEntry fans out devices for a member (simultaneous within a member)
func (d Dialplan) buildMemberEntry(group datastore.Group, dp datastore.DialplanParams, userID string) string {
	deviceTypes := []string{"", "_web", "_hw"}
	users := make([]string, 0, len(deviceTypes))
	var u string
	for _, deviceType := range deviceTypes {
		if !d.shouldIncludeExtensionDevice(userID, deviceType, dp.Domain) {
			continue
		}
		// if Auto recording is ON add channels recording params
		u = d.buildDeviceEntry("DEPARTMENT", group.Uuid, group.Name, group.CallAction.OfficeHour.Timeout, dp, userID, deviceType)
		users = append(users, u)
	}
	return strings.Join(users, ",")
}

func rotate[T any](s []T, k int) []T {
	n := len(s)
	if n == 0 {
		return s
	}
	k = ((k % n) + n) % n
	return append(s[k:], s[:k]...)
}

func shuffle[T any](s []T) {
	n := len(s)
	for i := n - 1; i > 0; i-- {
		j := rand.Intn(i + 1)
		s[i], s[j] = s[j], s[i]
	}
}
