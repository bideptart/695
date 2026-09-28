package serverhttp

import (
	"net/http"
	"strings"
	"text/template"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

const ()

type dialplanForm map[string][]string

type dialplanRequest struct {
	uuid                 string
	hostname             string
	context              string
	destinationNumber    string
	fromUser             string
	domain               string
	did                  string
	record               string
	dynamicrecord        string
	sipCallId            string
	referredBy           string
	accountcode          string
	companyuuid          string
	holdmusic            string
	callCredit           string
	voicemailGreeting    string
	planUuid             string
	leadUuid             string
	ft                   string
	fv                   string
	fn                   string
	billingOwnerUUID     string
	billingLegRole       string
	billingSegment       string
	billable             string
	businessDestination  string
	displayDestination   string
	outboundRowOwner     string
	transferHistory      string
	transferSource       string
	callReceived         string
	originatingLegUUID   string
	timeout              string
	cidName              string
	cidNumber            string
	originalCallerNumber string
	callerIDFromPortal   bool
	dialPrefix           string
	xfer                 string
	xferUser             string
	confCallBack         string
	confId               string
	section              string
	callDirection        string
	callDestination      string
	// ai
	aiAgentId   string
	aiSessionId string
	aiKey       string
	// // campaign
	// contactUuid        string
	// campaignType       string
	// campaignUuid       string
	// campaignNumberUuid string

	form      dialplanForm
	timestamp time.Time
}

func (d dialplanRequest) get(key string) string {
	if vs := (d).form[key]; len(vs) > 0 {
		return vs[0]
	}
	return ""
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func newDialplanRequest(r *http.Request) dialplanRequest {
	r.ParseForm()
	d := dialplanRequest{}
	f := dialplanForm(r.PostForm)
	d.form = f
	d.timestamp = time.Now()
	d.uuid = d.get("Unique-ID")
	d.hostname = d.get("FreeSWITCH-Hostname")
	d.context = d.get("Hunt-Context")
	d.cidName = d.get("Hunt-Caller-ID-Name")
	d.cidNumber = d.get("Hunt-Caller-ID-Number")
	d.originalCallerNumber = d.get("variable_sip_h_X-originalNumber")
	d.destinationNumber = d.get("Hunt-Destination-Number")
	d.fromUser = d.get("variable_sip_from_user")
	d.confCallBack = d.get("variable_conference_callback")
	d.confId = d.get("variable_conference_name")
	d.sipCallId = d.get("variable_sip_call_id")
	if d.get("variable_sip_h_X-CallerId") != "" {
		d.cidNumber = d.get("variable_sip_h_X-CallerId")
		d.callerIDFromPortal = true
	} else if d.get("variable_effective_caller_id_number") != "" {
		d.cidNumber = d.get("variable_effective_caller_id_number")
	}
	for _, suffix := range []string{"", "_web", "_hw"} {
		d.cidNumber = strings.TrimSuffix(d.cidNumber, suffix)
	}
	d.dialPrefix = d.get("variable_dial_prefix")
	d.domain = d.get("variable_sip_h_X-Domain")
	d.did = d.get("variable_sip_h_X-DID")
	d.record = d.get("variable_sip_h_X-Record")
	d.holdmusic = d.get("variable_sip_h_X-HoldMusic")
	d.dynamicrecord = d.get("variable_sip_h_X-RecordDynamic")
	d.aiAgentId = d.get("variable_sip_h_X-AIAgentId")
	d.aiKey = d.get("variable_sip_h_X-AIKey")
	d.aiSessionId = d.get("variable_sip_h_X-AiSessionId")
	d.referredBy = d.get("variable_sip_h_Referred-By")
	d.xfer = d.get("variable_attxfer_callthis")
	if d.get("variable_sip_contact_user") != "nobody" {
		d.xferUser = d.get("variable_sip_contact_user")
	} else {
		d.xferUser = d.get("Hunt-Callee-ID-Number")
	}
	d.section = d.get("section")
	d.callDirection = d.get("Call-Direction")
	d.callDestination = d.get("Caller-Destination-Number")
	d.ft = firstNonEmpty(d.get("variable_forward_type"), d.get("variable_sip_h_X-ForwardType"))
	d.fv = firstNonEmpty(d.get("variable_forward_value"), d.get("variable_sip_h_X-ForwardValue"))
	d.fn = firstNonEmpty(d.get("variable_forward_name"), d.get("variable_sip_h_X-ForwardName"))
	d.billingOwnerUUID = firstNonEmpty(d.get("variable_sip_h_X-Billing-Owner-UUID"), d.get("variable_billing_owner_uuid"))
	d.billingLegRole = firstNonEmpty(d.get("variable_sip_h_X-Billing-Leg-Role"), d.get("variable_billing_leg_role"))
	d.billingSegment = firstNonEmpty(d.get("variable_sip_h_X-Billing-Segment"), d.get("variable_billing_segment"))
	d.billable = firstNonEmpty(d.get("variable_sip_h_X-Billable"), d.get("variable_billable"))
	d.businessDestination = firstNonEmpty(d.get("variable_sip_h_X-Business-Destination"), d.get("variable_business_destination"))
	d.displayDestination = firstNonEmpty(d.get("variable_sip_h_X-Display-Destination"), d.get("variable_display_destination"))
	d.outboundRowOwner = firstNonEmpty(d.get("variable_sip_h_X-Outbound-Row-Owner"), d.get("variable_outbound_row_owner"))
	d.transferHistory = d.get("variable_transfer_history")
	d.transferSource = d.get("variable_transfer_source")
	d.callReceived = d.get("variable_call_received")
	d.originatingLegUUID = d.get("variable_originating_leg_uuid")
	d.timeout = d.get("variable_call_timeout")
	d.accountcode = d.get("variable_accountcode")
	d.companyuuid = d.get("variable_company_uuid")
	d.planUuid = d.get("variable_plan_uuid")
	d.leadUuid = d.get("variable_lead_uuid")
	d.callCredit = d.get("variable_call_credit")
	d.voicemailGreeting = d.get("variable_vm_greeting")
	// campaign data
	// d.contactUuid = d.get("variable_sip_h_X-ContactUuid")
	// d.campaignType = d.get("variable_sip_h_X-CampaignType")
	// d.campaignUuid = d.get("variable_sip_h_X-CampaignUuid")
	// d.campaignNumberUuid = d.get("variable_sip_h_X-CampaignNumberUuid")
	return d
}

func renderTemplate(w http.ResponseWriter, path string, data any, logger *zap.Logger) {
	t, err := template.ParseFiles(path)
	if err != nil {
		logger.Error("could not parse template", zap.Error(err))
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if err := t.Execute(w, data); err != nil {
		logger.Error("could not execute template", zap.Error(err))
		w.WriteHeader(http.StatusInternalServerError)
	}
}

func setDialplanParams(d dialplanRequest, user string) datastore.DialplanParams {
	return datastore.DialplanParams{
		// Core routing info
		Context:           d.context,
		Domain:            d.domain,
		DID:               d.did,
		User:              user,
		Uuid:              d.uuid,
		DialPrefix:        d.dialPrefix,
		DestinationNumber: d.destinationNumber,

		// Optional routing/customization
		Accountcode: d.accountcode,
		CompanyUuid: d.companyuuid,
		Timeout:     d.timeout,
		PlanUuid:    d.planUuid,

		// Forwarding info
		ForwardType:         d.ft,
		ForwardValue:        d.fv,
		ForwardName:         d.fn,
		BillingOwnerUUID:    d.billingOwnerUUID,
		BillingLegRole:      d.billingLegRole,
		BillingSegment:      d.billingSegment,
		Billable:            d.billable,
		BusinessDestination: d.businessDestination,
		DisplayDestination:  d.displayDestination,
		OutboundRowOwner:    d.outboundRowOwner,
		TransferHistory:     d.transferHistory,
		TransferSource:      d.transferSource,
		CallReceived:        d.callReceived,
		OriginatingLegUUID:  d.originatingLegUUID,

		// Voicemail info
		VoicemailGreeting: d.voicemailGreeting,

		// Call handling
		Credit:                  d.callCredit,
		AutoRecord:              d.record,
		HoldMusic:               d.holdmusic,
		DynamicRecord:           d.dynamicrecord,
		EffectiveCallerIDNumber: d.cidNumber,
		OriginalCallerNumber:    d.originalCallerNumber,

		CallerIDFromPortal: d.callerIDFromPortal,
		ChannelID:          d.uuid,

		// ai
		AiAgentId:   d.aiAgentId,
		AiKey:       d.aiKey,
		AiSessionId: d.aiSessionId,

		// Camapign handling
		// CampaignNumberUuid: d.campaignNumberUuid,
		// CampaignUuid:       d.campaignUuid,
		// ContactUuid:        d.campaignUuid,
		// CampaignType: d.campaignType,
	}
}

func normalizeUser(d dialplanRequest) string {
	user := d.fromUser
	if d.get("variable_xferUser") != "" {
		user = d.get("variable_xferUser")
	}
	if d.xferUser != "" && (d.destinationNumber == "att_xfer" || d.context == "xfer") {
		user = d.xferUser
	}
	for _, suffix := range []string{"", "_web", "_hw"} {
		user = strings.TrimSuffix(user, suffix)
	}
	return user
}

func normalizeSipCallId(id string) string {
	if id == "" {
		return ""
	}
	return strings.Split(id, "@")[0]
}

func (h httpHandler) renderOrNotFound(w http.ResponseWriter, ok bool, data any, context string, extra zap.Field) {
	if !ok {
		h.logger.Debug("ignoring "+context, extra)
		h.notFound(w)
		return
	}
	renderTemplate(w, h.dialplanInternalTemplateFilePath, data, h.logger)
}

func (h httpHandler) dialplanHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	d := newDialplanRequest(r)

	d.sipCallId = normalizeSipCallId(d.sipCallId)
	user := normalizeUser(d)
	domain := d.domain
	if d.context == "features" && d.destinationNumber == "att_xfer" {
		h.logger.Info("Getting Logs for att_xfer", zap.String("xferDomain", domain), zap.String("xferUser", user))
		x, ok := h.dialplan.AttXferXML(ctx, d.context, user, d.uuid, d.destinationNumber, domain)
		h.renderOrNotFound(w, ok, x, "att_xfer dialplan", zap.String("destination number", d.destinationNumber))
		return
	}
	h.logger.Info("Getting Logs for number", zap.String("context", d.context), zap.String("cidnumber", d.cidNumber), zap.String("destinationNumber", d.destinationNumber))
	switch d.context {
	case "number":
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.NumberXML(dp)
		h.renderOrNotFound(w, ok, x, "group dialplan xml", zap.String("destination number", d.destinationNumber))

	case "message":
		h.logger.Info("Getting Logs for message", zap.String("domain", domain), zap.String("message", d.destinationNumber))
		dp := setDialplanParams(d, user)
		x := h.dialplan.MessageXML(dp)
		renderTemplate(w, h.dialplanInternalTemplateFilePath, x, h.logger)

	case "public":
		if d.callDirection == "inbound" {
			h.logger.Info("Getting Logs for public", zap.String("domain", domain), zap.String("uuid", d.uuid))
			x, ok := h.dialplan.NumberDialplanXML(ctx, d.context, d.cidName, d.cidNumber, d.uuid, d.callDestination, d.sipCallId)
			if !ok {
				h.logger.Debug("ignoring public dialplan request", zap.String("destination number", d.callDestination), zap.String("uuid", d.uuid))
				h.notFound(w)
				return
			}
			renderTemplate(w, h.dialplanTemplateFilePath, x, h.logger)
		}
	case "department", "group":
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.GroupDialplanXML(dp)
		h.renderOrNotFound(w, ok, x, "group dialplan xml", zap.String("destination number", d.destinationNumber))

	case "voicemail":
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.VoicemailDialplanXML(dp)
		h.renderOrNotFound(w, ok, x, "voicemail xml", zap.String("destination number", d.destinationNumber))

	case "voicemailgroup":
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.VoicemailGroupDialplanXML(dp)
		h.renderOrNotFound(w, ok, x, "voicemailgroup xml", zap.String("destination number", d.destinationNumber))

	case "queue":
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.QueueDialplanXML(ctx, dp)
		h.renderOrNotFound(w, ok, x, "queue dialplan request", zap.String("queue", d.destinationNumber))

	case "client":
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.ClientDialplanXML(ctx, dp)
		h.renderOrNotFound(w, ok, x, "client dialplan request", zap.String("client", d.destinationNumber))

	case "ivr":
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.IVRDialplanXML(ctx, dp)
		h.renderOrNotFound(w, ok, x, "ivr dialplan request", zap.String("ivr", d.destinationNumber))

	case "ai":
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.AIDialplanXML(ctx, dp)
		h.renderOrNotFound(w, ok, x, "ai dialplan request", zap.String("ai", d.destinationNumber))

	case "internal":
		h.logger.Info("Getting Logs for internal", zap.String("domain", domain), zap.String("destinationNumber", d.destinationNumber))
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.UserDialplanXML(dp, d.cidName, d.cidNumber)
		h.renderOrNotFound(w, ok, x, "internal dialplan request", zap.String("user", user))

	case "extension":
		h.logger.Info("Getting Logs for exten", zap.String("planUuid", d.planUuid), zap.String("exten", d.destinationNumber))
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.ExtensionXML(dp)
		h.renderOrNotFound(w, ok, x, "extension dialplan request", zap.String("user", user))

	case "xfer":
		h.logger.Info("Getting Logs for xfer", zap.String("xferDomain", d.domain), zap.String("xferUser", user), zap.String("d.variable_sip_contact_user", d.get("variable_sip_contact_user")))
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.XferXML(ctx, dp, d.referredBy)
		h.renderOrNotFound(w, ok, x, "user dialplan request", zap.String("user", user))

	case "ai-conference":
		h.logger.Info("Getting Logs for xfer", zap.String("xferDomain", d.domain), zap.String("xferUser", user), zap.String("d.variable_sip_contact_user", d.get("variable_sip_contact_user")))
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.ConferenceXML(ctx, dp)
		h.renderOrNotFound(w, ok, x, "user dialplan request", zap.String("user", user))

	case "campaign":
		h.logger.Info("Getting Logs for xfer", zap.String("xferDomain", d.domain), zap.String("xferUser", user), zap.String("d.variable_sip_contact_user", d.get("variable_sip_contact_user")))
		dp := setDialplanParams(d, user)
		x, ok := h.dialplan.CampaignXML(dp)
		h.renderOrNotFound(w, ok, x, "user dialplan request", zap.String("user", user))

	case "conference":
		h.notFound(w)
	}
}
