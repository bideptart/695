package dialplan

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"github.com/google/uuid"
	"go.uber.org/zap"
)

func (d Dialplan) commonXML(context string, n datastore.Number, uuid string, cidNumber string, sipCallId string) []datastore.ActionXML {
	var a []datastore.ActionXML

	a = append(a, d.buildContextVarsXML(n, uuid)...)

	if n.ForwardCallAction.Media.Welcome.Enabled {
		a = append(a, d.addMediaGreeting(n.CompanyID, n.ForwardCallAction.Media.Welcome.Value, n.Domain)...)
	}
	// On-Hold Music
	if n.ForwardCallAction.Media.Hold.Enabled {
		mu := d.getLocalMediaPath(n.CompanyID, n.ForwardCallAction.Media.Hold.Value)
		a = append(a, d.addSetAction("export", fmt.Sprintf("hold_music=%s", mu)))
	}
	// Voicemail Music
	if n.ForwardCallAction.Media.Voicemail.Enabled {
		a = append(a, d.addSetAction("export", fmt.Sprintf("vm_greeting=%s", n.ForwardCallAction.Media.Voicemail.Value)))
	}
	a = append(a, d.addSetAction("set", fmt.Sprintf("call_timeout=%d", DefaultCallTimeout)))

	// Add call recording if already not started
	a = append(a, d.addRecordingOptions(n.ForwardCallAction.Condition.Recording.Automatic.Enabled, n.ForwardCallAction.Condition.Recording.OnDemand.Enabled, uuid, "Inbound")...)

	// Display number setting
	a = append(a, d.callerFormatter(n.ForwardCallAction.Condition.DisplayNumber, cidNumber, datastore.DialplanParams{})...)
	// Check operational hours (custom routing, office hours, after-hours)
	if isOpen, actions := d.checkOperationalHours(n.ForwardCallAction.Condition.OperationalHours, n.Domain); !isOpen {
		// For after-hours, prepend forwarding headers before the dialplan actions
		if len(actions) > 1 {
			a = append(a, d.addForwardingHeaders(n.ForwardCallAction.Condition.OperationalHours.AfterHourAction)...)
		}
		return append(a, actions...)
	}
	// contact lookup and set contact uuid header for personalization in greetings
	dbName := d.databasePrefix + strings.TrimSuffix(n.Domain, "."+d.baseDomain)
	contactActions, isBlocked := d.contactXML(cidNumber, n.Domain, n.CompanyID, dbName, "")
	if isBlocked {
		return d.handleInboundRejectedResponse(a, "CALL_REJECTED", "BLOCKED_CONTACT")
	}
	a = append(a, contactActions...)
	// Office hours routing
	if n.ForwardCallAction.CallAction.OfficeHourAction.Type == "AI" {
		a = append(a,
			d.addSetAction("set", "hangup_after_bridge=false"),
			d.addSetAction("set", fmt.Sprintf("ai_user_id=%s", n.AIUserID.String)),
			d.addSetAction("set", fmt.Sprintf("ai_api_key=%s", n.APIKey.String)),
			d.addSetAction("set", fmt.Sprintf("ai_agent_id=%s", n.ForwardCallAction.CallAction.OfficeHourAction.Value)),
		)
	} else {
		a = append(a, d.addSetAction("set", "hangup_after_bridge=true"))
	}

	a = append(a, d.addForwardingHeaders(n.ForwardCallAction.CallAction.OfficeHourAction)...)
	a = append(a, d.callTypeDialplanXML(n.ForwardCallAction.CallAction.OfficeHourAction.Type, n.ForwardCallAction.CallAction.OfficeHourAction.Value, n.Domain)...)

	return a
}

func (d Dialplan) buildContextVarsXML(n datastore.Number, uuid string) []datastore.ActionXML {
	// 1) All the “set” actions
	setActions := []datastore.ActionXML{
		d.addSetAction("set", "session_in_hangup_hook=true"),
		d.addSetAction("export", "call_received=Y"),
		d.addSetAction("set", "continue_on_fail=true"),
		d.addSetAction("set", "call_waiting=true"),
		d.addSetAction("set", fmt.Sprintf("did_name=%s", n.Name.String)),
		d.addSetAction("set", fmt.Sprintf("did_number=%s", n.Number)),
		d.addSetAction("bind_meta_app", "1 b s execute_extension::att_xfer XML features"),
		d.addSetAction("ring_ready", ""),
		d.addSetAction("set", "ringback=${us-ring}"),
	}

	// 2) All the “export” actions
	exportActions := []datastore.ActionXML{
		d.addSetAction("export", fmt.Sprintf("sip_h_X-Domain=%s", n.Domain)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-cid=%s", uuid)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-DID=%s", n.Number)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-SentimentMonitor=%t", n.ForwardCallAction.CallAction.AiCallMonitoring)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-Transcript=%t", n.ForwardCallAction.CallAction.Transcription)),
		d.addSetAction("export", "x_path=;fs_path=sip:${distributor sipcore ${sofia profile internal gwlist down}}"),
		d.addSetAction("export", fmt.Sprintf("accountcode=%s", n.UserID.String)),
		d.addSetAction("export", fmt.Sprintf("company_uuid=%s", n.CompanyID)),
		d.addSetAction("export", fmt.Sprintf("client_uuid=%s", n.ClientID.String)),
		d.addSetAction("export", fmt.Sprintf("site_uuid=%s", n.SiteID.String)),
		d.addSetAction("export", fmt.Sprintf("plan_uuid=%s", n.PlanUuid)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ClientUuid=%s", n.ClientID.String)),
	}

	// 3) Concatenate them into one slice
	actions := make([]datastore.ActionXML, 0, len(setActions)+len(exportActions))
	actions = append(actions, setActions...)
	actions = append(actions, exportActions...)
	return actions
}

func valueOrFallback(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}

func (d Dialplan) addForwardingHeaders(action datastore.FailOver) []datastore.ActionXML {
	a := []datastore.ActionXML{}

	a = append(a,
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardType=%s", action.Type)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardName=%s", valueOrFallback(action.Label, action.Name))),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardValue=%s", action.Value)),
		d.addSetAction("set", fmt.Sprintf("forward_type=%s", action.Type)),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", valueOrFallback(action.Label, action.Name))),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", action.Value)),
	)
	if action.Type == "PHONE" {
		a = append(a, d.addSetAction("set", "DIALSTATUS=Forward Enabled"))
	}
	return a
}

func (d Dialplan) addRecordingOptions(autoEnabled bool, manualEnabled bool, uuid, direction string) []datastore.ActionXML {
	return d.recordingXML(autoEnabled, manualEnabled, uuid, direction, autoEnabled)
}

func (d Dialplan) addMediaGreeting(companyuuid string, media string, domain string) []datastore.ActionXML {
	url := d.getLocalMediaPath(companyuuid, media)
	return d.callTypeDialplanXML("PLAYMESSAGE", url, domain)
}

func (d Dialplan) formatNumber(number string) string {
	if !strings.HasPrefix(number, "+") && len(number) > 8 {
		number = "+" + number
	}
	return number
}

func (d Dialplan) formatNumberinE164(number string) string {
	if strings.HasPrefix(number, "+") && len(number) > 8 {
		number = strings.TrimPrefix(number, "+")
	}
	return number
}

func (d Dialplan) callerFormatter(dn datastore.DisplayNumberSetting, number string, dp datastore.DialplanParams) []datastore.ActionXML {
	// Pre-allocate slice with expected capacity
	a := make([]datastore.ActionXML, 0, 3)
	if dp.OriginalCallerNumber != "" {
		a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-originalNumber=%s", dp.OriginalCallerNumber)))
	} else {
		a = append(a, d.addSetAction("export", fmt.Sprintf("sip_h_X-originalNumber=%s", number)))
	}

	if !dn.Incoming.Value && dn.Incoming.Value == false {
		a = append(a,
			d.addSetAction("export", "effective_caller_id_name=Private Number"),
			d.addSetAction("export", "effective_caller_id_number=Private Number"),
		)
		return a
	}

	formattedNumber := d.formatNumberinE164(number)
	ft := dn.Masking.Type
	fv := dn.Masking.Value

	// Use a single switch for all transformations
	switch ft {
	case "P":
		formattedNumber = fv + formattedNumber
	case "E":
		formattedNumber = formattedNumber + fv
	case "R":
		formattedNumber = fv
	case "S":
		num, _ := strconv.ParseInt(fv, 10, 64)
		if runes := []rune(formattedNumber); int64(len(runes)) >= num {
			formattedNumber = string(runes[num:])
		}
	}

	// Add the effective caller ID actions
	a = append(a,
		d.addSetAction("export", fmt.Sprintf("effective_caller_id_name=%s", formattedNumber)),
		d.addSetAction("export", fmt.Sprintf("effective_caller_id_number=%s", formattedNumber)),
	)
	return a
}

func (d Dialplan) getCallRoutes(context string, number string, domain string, planUuid string, companyUuid string, didNumber string) ([]byte, bool) {
	var b []byte
	data := url.Values{}
	data.Set("number", number)
	data.Set("domain", domain)
	data.Set("planUuid", planUuid)
	data.Set("companyUuid", companyUuid)
	data.Set("didNumber", didNumber)
	data.Set("context", context)
	url := fmt.Sprintf("%s/rates", d.httpRatesAddr)
	req, err := http.NewRequest("POST", url, strings.NewReader(data.Encode()))
	if err != nil {
		d.logger.Error("error httppostapi:", zap.Error(err))
		return b, false
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	// Add 10 second timeout
	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		d.logger.Debug("error fetching call routes", zap.Error(err))
		return b, false
	}
	defer resp.Body.Close()
	b, err = io.ReadAll(resp.Body)
	if err != nil {
		return b, false
	}
	if resp.StatusCode != http.StatusOK {
		d.logger.Info("inside rates not ok", zap.String("response", string(b)))
		return b, false
	}

	return b, true
}

func (d Dialplan) freeDestination(regex string, number string) bool {
	// Clean up regex pattern
	cleanedRegex := strings.ReplaceAll(regex, "[", "")
	cleanedRegex = strings.ReplaceAll(cleanedRegex, "]", "")
	cleanedRegex = strings.ReplaceAll(cleanedRegex, "\"", "")
	cleanedRegex = strings.ReplaceAll(cleanedRegex, " ", "")
	cleanedRegex = strings.ReplaceAll(cleanedRegex, ",", "|")

	// Construct the regex pattern
	pattern := fmt.Sprintf(`^\+?%s(\d+)$`, cleanedRegex)

	// Compile the regex pattern to avoid runtime errors
	re, err := regexp.Compile(pattern)
	if err != nil {
		d.logger.Error("regex compilation failed", zap.String("pattern", pattern), zap.Error(err))
		return false
	}

	// Match the number against the regex pattern
	return re.MatchString(number)
}

func (d Dialplan) addSetAction(app, data string) datastore.ActionXML {
	return datastore.ActionXML{Application: app, Data: data}
}

func (d Dialplan) handleInboundRejectedResponse(a []datastore.ActionXML, dialstatus string, reason string) []datastore.ActionXML {
	return append(a,
		d.addSetAction("set", fmt.Sprintf("DIALSTATUS=%s", reason)),
		d.addSetAction("set", fmt.Sprintf("call_failure_reason=%s", reason)),
		d.addSetAction("hangup", "CALL_REJECTED"),
	)
}

var billingIDReplacer = strings.NewReplacer(" ", "", ":", "_", ",", "_", ";", "_")

type routeScope struct {
	domain      string
	accountCode string
	companyUUID string
	siteUUID    string
}

type billingMetadata struct {
	ownerUUID      string
	legRole        string
	segment        string
	billable       string
	destination    string
	idempotencyKey string
}

type billingField struct {
	headerName   string
	variableName string
	value        string
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}

	return ""
}

func assignment(name, value string) string {
	return name + "=" + value
}

func billingOwnerUUID(dp datastore.DialplanParams) string {
	return firstNonEmpty(dp.BillingOwnerUUID, dp.Uuid, dp.ChannelID)
}

func billingIDPart(value string) string {
	return billingIDReplacer.Replace(strings.TrimSpace(value))
}

func billingLegRole(dp datastore.DialplanParams) (role, segment string) {
	if strings.EqualFold(strings.TrimSpace(dp.Context), "xfer") {
		return "pstn_transfer_target", "post_transfer"
	}

	return "original_pstn", "original"
}

func billingBusinessDestination(
	dp datastore.DialplanParams,
	destination string,
) string {
	return firstNonEmpty(destination, dp.ForwardValue, dp.DestinationNumber)
}

func newRouteScope(dp datastore.DialplanParams) routeScope {
	accountCode := firstNonEmpty(dp.Accountcode, dp.CompanyUuid)

	return routeScope{
		domain:      strings.TrimSpace(dp.Domain),
		accountCode: accountCode,
		companyUUID: firstNonEmpty(dp.CompanyUuid, accountCode),
	}
}

func (d Dialplan) routeScopeActions(dp datastore.DialplanParams) []datastore.ActionXML {
	scope := newRouteScope(dp)

	return []datastore.ActionXML{
		d.addSetAction("export", assignment("sip_h_X-Domain", scope.domain)),
		d.addSetAction("export", assignment("domain_name", scope.domain)),
		d.addSetAction("export", assignment("accountcode", scope.accountCode)),
		d.addSetAction("export", assignment("company_uuid", scope.companyUUID)),
		d.addSetAction("export", assignment("site_uuid", scope.siteUUID)),
	}
}

func routeScopeBridgeVars(dp datastore.DialplanParams) []string {
	scope := newRouteScope(dp)

	return []string{
		assignment("sip_h_X-Domain", scope.domain),
		assignment("domain_name", scope.domain),
		assignment("accountcode", scope.accountCode),
		assignment("company_uuid", scope.companyUUID),
	}
}

func (d Dialplan) billingIdempotencyKey(dp datastore.DialplanParams, segment, destination string) string {
	ownerUUID := billingIDPart(billingOwnerUUID(dp))
	formattedDestination := billingIDPart(d.formatNumber(destination))

	if ownerUUID == "" {
		ownerUUID = "unknown"
	}
	if formattedDestination == "" {
		formattedDestination = "unknown"
	}

	return strings.Join([]string{
		ownerUUID,
		billingIDPart(segment),
		formattedDestination,
	}, "_")
}

func (d Dialplan) newBillingMetadata(dp datastore.DialplanParams, billable bool, legRole, segment, destination string) billingMetadata {
	resolvedDestination := billingBusinessDestination(dp, destination)
	displayDestination := d.formatNumber(resolvedDestination)
	if displayDestination == "" {
		displayDestination = resolvedDestination
	}

	return billingMetadata{
		ownerUUID:      billingOwnerUUID(dp),
		legRole:        strings.TrimSpace(legRole),
		segment:        strings.TrimSpace(segment),
		billable:       strconv.FormatBool(billable),
		destination:    displayDestination,
		idempotencyKey: d.billingIdempotencyKey(dp, segment, resolvedDestination),
	}
}

func (metadata billingMetadata) fields() []billingField {
	return []billingField{
		{
			headerName:   "sip_h_X-Billing-Session-UUID",
			variableName: "billing_session_uuid",
			value:        metadata.ownerUUID,
		},
		{
			headerName:   "sip_h_X-Billing-Owner-UUID",
			variableName: "billing_owner_uuid",
			value:        metadata.ownerUUID,
		},
		{
			headerName:   "sip_h_X-Billing-Leg-Role",
			variableName: "billing_leg_role",
			value:        metadata.legRole,
		},
		{
			headerName:   "sip_h_X-Billing-Segment",
			variableName: "billing_segment",
			value:        metadata.segment,
		},
		{
			headerName:   "sip_h_X-Billable",
			variableName: "billable",
			value:        metadata.billable,
		},
		{
			headerName:   "sip_h_X-Business-Destination",
			variableName: "business_destination",
			value:        metadata.destination,
		},
		{
			headerName:   "sip_h_X-Display-Destination",
			variableName: "display_destination",
			value:        metadata.destination,
		},
		{
			headerName:   "sip_h_X-Billing-Idempotency-Key",
			variableName: "billing_idempotency_key",
			value:        metadata.idempotencyKey,
		},
	}
}

func normalizeOutboundRowOwner(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "technical":
		return "technical"
	case "business":
		return "business"
	default:
		return ""
	}
}

func (d Dialplan) outboundRowOwnerActions(owner string) []datastore.ActionXML {
	owner = normalizeOutboundRowOwner(owner)
	if owner == "" {
		return nil
	}

	return []datastore.ActionXML{
		d.addSetAction("export", assignment("sip_h_X-Outbound-Row-Owner", owner)),
		d.addSetAction("set", assignment("outbound_row_owner", owner)),
	}
}

func (d Dialplan) billingMetadataActions(dp datastore.DialplanParams, billable bool, legRole, segment, destination string) []datastore.ActionXML {
	metadata := d.newBillingMetadata(dp, billable, legRole, segment, destination)
	fields := metadata.fields()
	actions := d.routeScopeActions(dp)

	for _, field := range fields {
		actions = append(actions, d.addSetAction("export", assignment(field.headerName, field.value)))
	}

	for _, field := range fields {
		actions = append(actions, d.addSetAction("set", assignment(field.variableName, field.value)))
	}

	return actions
}

func (d Dialplan) bridgeBillingVars(dp datastore.DialplanParams, billable bool, legRole, segment, destination string) string {
	metadata := d.newBillingMetadata(dp, billable, legRole, segment, destination)
	fields := metadata.fields()
	values := routeScopeBridgeVars(dp)

	for _, field := range fields {
		values = append(values, assignment(field.headerName, field.value))
	}

	for _, field := range fields {
		values = append(values, assignment(field.variableName, field.value))
	}

	return strings.Join(values, ":")
}

// Helper function to construct the user string
func (d Dialplan) getUuid(path string, sourceuuid string, exten string) string {
	// Generate a new UUID
	newUUID := uuid.New()
	return fmt.Sprintf("%s/%s_%s_%s.wav", path, sourceuuid, newUUID, exten)
}

func (d Dialplan) buildDeviceEntry(ft string, fn string, fv string, timeout int, dp datastore.DialplanParams, userID, deviceType string) string {
	hangupHook := "api_hangup_hook=luarun /etc/freeswitch/scripts/bridge_bleg_report.lua ${originating_leg_uuid} ${originator} ${uuid} ${hangup_cause} ${answer_epoch} ${bridge_uuid}:session_in_hangup_hook=true"
	billingVars := d.bridgeBillingVars(dp, false, "technical_extension_b_leg", "technical", fv)
	return fmt.Sprintf(
		"[^^:sip_h_X-ForwardType=%s:sip_h_X-ForwardName=%s:sip_h_X-ForwardValue=%s:%s:leg_timeout=%d:%s]user/%s%s@%s",
		ft, fn, fv, billingVars, timeout, hangupHook, userID, deviceType, dp.Domain,
	)
}
