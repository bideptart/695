package callcenter

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/datastore/mongodb"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/events"
	"github.com/nats-io/nats.go"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.uber.org/zap"
)

type CallcenterEngine struct {
	ds       *mongodb.DS
	natsConn *nats.Conn
	eventPub *events.EventPublisher
	router   *RoutingEngine
	logger   *zap.Logger

	contactActivity contactActivityConfig
	httpClient      *http.Client
}

func New(ds *mongodb.DS, natsConn *nats.Conn, logger *zap.Logger, contactActivity ContactActivityConfig) (*CallcenterEngine, error) {
	engine := &CallcenterEngine{
		ds:              ds,
		natsConn:        natsConn,
		eventPub:        events.NewEventPublisher(natsConn, logger),
		logger:          logger,
		router:          NewRoutingEngine(ds, natsConn, 5, logger),
		contactActivity: contactActivity,
		httpClient: &http.Client{
			Timeout: 8 * time.Second,
		},
	}
	return engine, nil
}

// SubscribeToEvents subscribes to ESL and other events via NATS
func (ce *CallcenterEngine) SubscribeToEvents() error {
	_, err := ce.natsConn.Subscribe("callcenter.call-start", func(msg *nats.Msg) {
		ce.handleCallStart(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-start", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-end", func(msg *nats.Msg) {
		ce.handleCallEnd(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-end", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.conference-end", func(msg *nats.Msg) {
		ce.handleConferenceEnd(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.conference-end", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.conference-update", func(msg *nats.Msg) {
		ce.handleConferenceUpdate(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.conference-update", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-update", func(msg *nats.Msg) {
		ce.handleCallUpdate(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-update", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-ringing", func(msg *nats.Msg) {
		ce.handleCallRinging(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-ringing", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-waiting", func(msg *nats.Msg) {
		ce.handleCallWaiting(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-waiting", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-hold", func(msg *nats.Msg) {
		ce.handleCallHold(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-hold", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-unhold", func(msg *nats.Msg) {
		ce.handleCallUnhold(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-unhold", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-bridge", func(msg *nats.Msg) {
		ce.handleCallBridge(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-bridge", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-answered", func(msg *nats.Msg) {
		ce.handleCallAnswered(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-answered", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.member-offered", func(msg *nats.Msg) {
		ce.handleMemberOffered(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.member-offered", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.bridge-failed", func(msg *nats.Msg) {
		ce.handleBridgeFailed(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.bridge-failed", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.queue-call-bridge", func(msg *nats.Msg) {
		ce.handleQueueCallBridge(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.queue-call-bridge", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-sentiment-final", func(msg *nats.Msg) {
		ce.handleCallSentimentFinal(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-sentiment-final", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-sentiment-partial", func(msg *nats.Msg) {
		ce.handleCallSentimentPartial(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-sentiment-partial", zap.Error(err))
		return err
	}

	_, err = ce.natsConn.Subscribe("callcenter.call-tags-final", func(msg *nats.Msg) {
		ce.handleCallTagsFinal(msg)
	})
	if err != nil {
		ce.logger.Error("Failed to subscribe to callcenter.call-tags-final", zap.Error(err))
		return err
	}

	ce.logger.Info("Successfully subscribed to callcenter and livecalls events")
	return nil
}

// CallEvent is a unified event struct for all call-related events
type CallEvent struct {
	// Core identifiers
	Type            string `json:"type"`
	CallUUID        string `json:"call_uuid"`
	BLegUUID        string `json:"b_leg_uuid,omitempty"`
	ChannelUUID     string `json:"channel_uuid,omitempty"`
	OtherLegChannel string `json:"other_leg_channel,omitempty"`
	SIPCallID       string `json:"sip_call_id,omitempty"`

	// Call participant information
	CallerNumber string             `json:"caller_number,omitempty"`
	CallerName   string             `json:"caller_name,omitempty"`
	CalledNumber string             `json:"called_number,omitempty"`
	From         *mongodb.CallParty `json:"from,omitempty"`
	To           *mongodb.CallParty `json:"to,omitempty"`
	AnsweredBy   string             `json:"answered_by,omitempty"`

	// Call routing and type
	Direction          string `json:"direction,omitempty"` // inbound | outbound | local
	CallType           string `json:"call_type,omitempty"` // queue | direct | campaign | outbound | extension
	IsVIP              bool   `json:"is_vip,omitempty"`
	Domain             string `json:"domain,omitempty"`
	ForwardType        string `json:"forward_type,omitempty"`
	ForwardValue       string `json:"forward_value,omitempty"`
	ForwardName        string `json:"forward_name,omitempty"`
	DidNumber          string `json:"did_number,omitempty"`
	CampaignType       string `json:"campaign_type,omitempty"`
	CampaignName       string `json:"campaign_name,omitempty"`
	CampaignUUID       string `json:"campaign_uuid,omitempty"`
	CampaignNumberUUID string `json:"campaign_number_uuid,omitempty"`

	// Contact information
	ContactUUID           string                     `json:"contact_uuid,omitempty"`
	ContactName           string                     `json:"contact_name,omitempty"`
	ConferenceMembers     []mongodb.ConferenceMember `json:"conference_members,omitempty"`
	ConferenceMemberCount int                        `json:"conference_member_count,omitempty"`
	ConferenceID          string                     `json:"conference_id,omitempty"`
	ConferenceAction      string                     `json:"conference_action,omitempty"`
	ChangedMember         ConferenceChangedMember    `json:"changed_member,omitempty"`

	// Agent information
	AgentExtension   string             `json:"agent_extension,omitempty"`
	AgentExtensions  string             `json:"agent_extensions,omitempty"`
	AgentName        string             `json:"agent_name,omitempty"`
	AgentNames       string             `json:"agent_names,omitempty"`
	AgentStatus      string             `json:"agent_status,omitempty"` // ringing, answered, cancelled
	AIAgentStatus    string             `json:"ai_agent_status,omitempty"`
	Sentiment        string             `json:"sentiment,omitempty"`
	SentimentScores  map[string]float64 `json:"sentiment_scores,omitempty"`
	Intent           string             `json:"intent,omitempty"`
	IntentConfidence float64            `json:"intent_confidence,omitempty"`

	// Queue information
	Queue     string `json:"queue,omitempty"`
	Strategy  string `json:"strategy,omitempty"`
	QueueUUID string `json:"queue_uuid,omitempty"`

	// Context/routing path
	Context        string   `json:"context,omitempty"`
	ContextPath    []string `json:"context_path,omitempty"` // Array of context strings (e.g., ["public", "queue"])
	CurrentContext string   `json:"current_context,omitempty"`

	// Call timing and status
	Status      string `json:"status,omitempty"`
	TalkTimeSec int    `json:"talk_time_sec,omitempty"`
	HangupCause string `json:"hangup_cause,omitempty"`
	Cause       string `json:"cause,omitempty"` // completed, abandoned, timeout
	Timestamp   string `json:"timestamp,omitempty"`
}

type ConferenceChangedMember struct {
	UniqueID string `json:"uniqueId,omitempty"`
	Number   string `json:"number,omitempty"`
	Name     string `json:"name,omitempty"`
}

func normalizeOutboundCallEvent(event CallEvent) string {
	callerNumber := event.CallerNumber
	if isDialedDirection(event.Direction) {
		if callerNumber == "" && event.DidNumber != "" {
			callerNumber = event.DidNumber
		}
	}

	return callerNumber
}

func isDialedDirection(direction string) bool {
	switch strings.ToLower(strings.TrimSpace(direction)) {
	case "outbound", "local":
		return true
	default:
		return false
	}
}

func firstCSV(value string) string {
	parts := strings.Split(value, ",")
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func splitCSVValues(value string) []string {
	if strings.TrimSpace(value) == "" {
		return nil
	}

	parts := strings.Split(value, ",")
	normalized := make([]string, 0, len(parts))
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed != "" {
			normalized = append(normalized, trimmed)
		}
	}

	return normalized
}

func normalizeQueueAgentName(raw string, domain string) string {
	value := strings.TrimSpace(raw)
	if value == "" {
		return ""
	}

	if strings.Contains(value, ",") {
		value = firstCSV(value)
	}

	if slash := strings.LastIndex(value, "/"); slash >= 0 {
		value = value[slash+1:]
	}
	if semi := strings.Index(value, ";"); semi >= 0 {
		value = value[:semi]
	}

	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}

	localPart := value
	domainPart := strings.TrimSpace(domain)
	if at := strings.Index(value, "@"); at >= 0 {
		localPart = value[:at]
		if domainPart == "" {
			domainPart = value[at+1:]
		}
	}

	localPart = strings.TrimSpace(strings.TrimSuffix(strings.TrimSuffix(localPart, "_web"), "_hw"))
	if localPart == "" {
		return ""
	}
	if domainPart == "" {
		return localPart
	}
	return localPart + "@" + domainPart
}

func resolveOfferedAgent(event CallEvent) string {

	offeredAgent := strings.TrimSpace(event.AgentExtension)

	if offeredAgent == "" && strings.TrimSpace(event.AgentExtension) != "" {
		offeredAgent = event.AgentExtension + "@" + event.Domain
	}

	return offeredAgent
}

func agentExtensionFromName(name string) string {
	value := strings.TrimSpace(name)
	if value == "" {
		return ""
	}
	if at := strings.Index(value, "@"); at >= 0 {
		value = value[:at]
	}
	return strings.TrimSpace(strings.TrimSuffix(strings.TrimSuffix(value, "_web"), "_hw"))
}

func normalizeRoutingEvent(event *CallEvent) {
	callType := strings.ToLower(event.CallType)
	forwardType := strings.ToUpper(event.ForwardType)

	if callType == "group" || forwardType == "GROUP" {
		event.ForwardType = ""
		event.ForwardValue = ""
		event.ForwardName = ""
	}

	if event.ContactName != "" {
		if decoded, err := url.QueryUnescape(event.ContactName); err == nil {
			event.ContactName = decoded
		}
	}
}

func isQueueMemberEvent(event CallEvent) bool {
	if strings.EqualFold(event.CallType, "queue") || strings.EqualFold(event.ForwardType, "QUEUE") {
		return true
	}
	if event.Queue != "" || event.QueueUUID != "" {
		return true
	}
	for _, context := range event.ContextPath {
		if strings.EqualFold(context, "queue") {
			return true
		}
	}
	return strings.EqualFold(event.CurrentContext, "queue")
}

func clearQueuePreBridgeAgentFields(event *CallEvent) {
	if event == nil || !isQueueMemberEvent(*event) {
		return
	}

	event.AgentExtension = ""
	event.AgentName = ""
	event.AgentStatus = ""
}

func clearSelfRingingAgentFields(event *CallEvent) {
	if event == nil {
		return
	}

	if event.BLegUUID != "" && event.BLegUUID != event.CallUUID {
		return
	}

	caller := strings.TrimSpace(event.CallerNumber)
	agentExt := strings.TrimSpace(event.AgentExtension)
	agentName := strings.TrimSpace(event.AgentName)
	if caller == "" {
		return
	}

	if agentExt == caller || agentName == caller {
		event.AgentExtension = ""
		event.AgentName = ""
		event.AgentStatus = ""
	}
}

func isNoDocumentsError(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, mongo.ErrNoDocuments) || strings.Contains(strings.ToLower(err.Error()), "no documents in result")
}

func (ce *CallcenterEngine) shouldSkipSentimentForBLeg(ctx context.Context, callUUID string) (bool, string, error) {
	normalizedCallUUID := strings.TrimSpace(callUUID)
	if normalizedCallUUID == "" {
		return false, "", nil
	}

	callByBLeg, err := ce.ds.GetCallByBLegUUID(ctx, normalizedCallUUID)
	if err != nil {
		if isNoDocumentsError(err) {
			return false, "", nil
		}
		return false, "", err
	}

	if callByBLeg == nil {
		return false, "", nil
	}

	// If call_uuid matches b_leg_uuid, this is not a pure B-leg alias case.
	if strings.TrimSpace(callByBLeg.CallUUID) == normalizedCallUUID {
		return false, "", nil
	}

	return true, callByBLeg.CallUUID, nil
}

func (ce *CallcenterEngine) shouldSkipDomainGatedUpsertCreate(
	ctx context.Context,
	eventName string,
	callUUID string,
	domain string,
	existingCall *mongodb.LiveCall,
) bool {
	if strings.TrimSpace(domain) != "" {
		return false
	}

	if existingCall != nil {
		return false
	}

	call, err := ce.ds.GetCall(ctx, callUUID)
	if err == nil && call != nil {
		return false
	}

	if err == nil && call == nil {
		ce.logger.Warn(
			"Skipping live call upsert due to missing domain",
			zap.String("event", eventName),
			zap.String("call_uuid", callUUID),
			zap.String("reason", "domain_missing_new_call"),
		)
		return true
	}

	if isNoDocumentsError(err) {
		ce.logger.Warn(
			"Skipping live call upsert due to missing domain",
			zap.String("event", eventName),
			zap.String("call_uuid", callUUID),
			zap.String("reason", "domain_missing_new_call"),
		)
		return true
	}

	ce.logger.Warn(
		"Unable to verify existing live call for missing-domain event; proceeding",
		zap.String("event", eventName),
		zap.String("call_uuid", callUUID),
		zap.Error(err),
	)
	return false
}

func isObjectIDHex(value string) bool {
	if strings.TrimSpace(value) == "" {
		return false
	}
	_, err := primitive.ObjectIDFromHex(strings.TrimSpace(value))
	return err == nil
}

func resolveQueueKeyForMemberLookup(event CallEvent) string {
	candidates := []string{
		strings.TrimSpace(event.QueueUUID),
		strings.TrimSpace(event.Queue),
	}

	if strings.EqualFold(event.ForwardType, "QUEUE") && isObjectIDHex(event.ForwardValue) {
		candidates = append(candidates, strings.TrimSpace(event.ForwardValue))
	}

	for _, candidate := range candidates {
		if candidate != "" {
			return candidate
		}
	}
	return ""
}

func (ce *CallcenterEngine) resolveQueueMemberUUID(ctx context.Context, event CallEvent, preferredStatuses []string) (string, error) {
	queueKey := resolveQueueKeyForMemberLookup(event)
	if queueKey == "" {
		return "", nil
	}

	if strings.TrimSpace(event.SIPCallID) != "" {
		memberBySIP, err := ce.ds.GetMemberByQueueAndSIPCallID(ctx, queueKey, event.SIPCallID, preferredStatuses)
		if err != nil {
			return "", err
		}
		if memberBySIP != nil && memberBySIP.UUID != "" {
			return memberBySIP.UUID, nil
		}
	}

	offeredMember, err := ce.ds.GetOfferedMember(ctx, queueKey)
	if err != nil {
		return "", err
	}
	if offeredMember != nil && offeredMember.UUID != "" {
		return offeredMember.UUID, nil
	}

	latestMember, err := ce.ds.GetLatestMemberByQueueAndStatuses(ctx, queueKey, preferredStatuses)
	if err != nil {
		return "", err
	}
	if latestMember != nil && latestMember.UUID != "" {
		return latestMember.UUID, nil
	}

	return "", nil
}

func shouldDelayQueueHangup(event CallEvent, currentCall *mongodb.LiveCall) bool {
	if currentCall == nil {
		return false
	}

	isQueueCall := strings.EqualFold(currentCall.CallType, "queue")
	if !isQueueCall {
		for _, context := range currentCall.ContextPath {
			if strings.EqualFold(context, "queue") {
				isQueueCall = true
				break
			}
		}
	}

	if !isQueueCall {
		return false
	}

	return strings.EqualFold(event.HangupCause, "NO_ANSWER")
}

func (ce *CallcenterEngine) handleCallStart(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-start event", zap.Error(err))
		return
	}

	if event.CallUUID == "" {
		ce.logger.Warn("call-start event missing call_uuid, skipping")
		return
	}

	normalizeRoutingEvent(&event)
	clearQueuePreBridgeAgentFields(&event)
	clearSelfRingingAgentFields(&event)
	clearSelfRingingAgentFields(&event)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if ce.shouldSkipDomainGatedUpsertCreate(ctx, "call-start", event.CallUUID, event.Domain, nil) {
		return
	}

	// Resolve company UUID from domain when available
	var companyUUID primitive.ObjectID
	// if event.Domain != "" {
	// 	id, err := ce.ds.GetCompanyUUIDByDomain(ctx, event.Domain)
	// 	if err != nil {
	// 		ce.logger.Debug("Could not resolve company for domain", zap.String("domain", event.Domain))
	// 	} else {
	// 		companyUUID = id
	// 	}
	// }

	var queueUUID primitive.ObjectID
	if event.QueueUUID != "" {
		if id, err := primitive.ObjectIDFromHex(event.QueueUUID); err == nil {
			queueUUID = id
		}
	}
	if queueUUID.IsZero() && event.Queue != "" {
		if id, err := primitive.ObjectIDFromHex(event.Queue); err == nil {
			queueUUID = id
		}
	}

	// Determine if this is an outbound dialed call
	isCallDialed := isDialedDirection(event.Direction)
	ce.logger.Info("Processing call-start event",
		zap.String("call_uuid", event.CallUUID),
		zap.String("direction", event.Direction),
		zap.Bool("call_dialed", isCallDialed),
		zap.String("call_type", event.CallType),
		zap.String("caller_number", event.CallerNumber),
	)

	callerNumber := normalizeOutboundCallEvent(event)

	// Create live call record from event
	call := &mongodb.LiveCall{
		CallUUID:              event.CallUUID,
		BLegUUID:              event.BLegUUID,
		SIPCallID:             event.SIPCallID,
		CallerNumber:          callerNumber,
		CallerName:            event.CallerName,
		CalledNumber:          event.CalledNumber,
		From:                  event.From,
		To:                    event.To,
		CallType:              event.CallType,
		IsVIP:                 event.IsVIP,
		Direction:             event.Direction,
		CallDialed:            isCallDialed, // Mark as dialed for outbound calls
		Status:                "created",
		ForwardType:           event.ForwardType,
		ForwardValue:          event.ForwardValue,
		ForwardName:           event.ForwardName,
		DidNumber:             event.DidNumber,
		CampaignType:          event.CampaignType,
		CampaignName:          event.CampaignName,
		CampaignUUID:          event.CampaignUUID,
		CampaignNumberUUID:    event.CampaignNumberUUID,
		ContactUUID:           event.ContactUUID,
		ContactName:           event.ContactName,
		Domain:                event.Domain,
		AgentExtension:        event.AgentExtension,
		AgentName:             event.AgentName,
		AIAgentStatus:         event.AIAgentStatus,
		ContextPath:           event.ContextPath,
		CurrentContext:        event.CurrentContext,
		QueueUUID:             queueUUID,
		ConferenceMembers:     event.ConferenceMembers,
		ConferenceMemberCount: event.ConferenceMemberCount,
		CompanyUUID:           companyUUID,
	}

	ce.logger.Debug("Storing call record",
		zap.String("call_uuid", call.CallUUID),
		zap.String("direction", call.Direction),
		zap.Bool("call_dialed", call.CallDialed),
		zap.String("status", call.Status),
	)

	// Store call in database (follows same pattern as incoming calls)
	result, err := ce.ds.UpsertCallFromPresence(ctx, call)
	if err != nil {
		ce.logger.Error("Failed to store call",
			zap.Error(err),
			zap.String("call_uuid", event.CallUUID),
			zap.String("direction", event.Direction),
		)
	} else {
		ce.logger.Info("Call started and stored",
			zap.String("call_uuid", event.CallUUID),
			zap.String("type", event.CallType),
			zap.String("direction", event.Direction),
			zap.Bool("call_dialed", result.CallDialed),
		)
	}

	if isQueueMemberEvent(event) {
		member := &mongodb.Member{
			UUID:           event.CallUUID,
			SessionUUID:    event.CallUUID,
			QueueUUID:      queueUUID,
			Queue:          event.Queue,
			IsVIP:          event.IsVIP,
			CallerName:     event.CallerName,
			CallerNumber:   event.CallerNumber,
			CallerUniqueID: event.CallUUID,
			ChannelUUID:    event.ChannelUUID,
			SIPCallID:      event.SIPCallID,
			CompanyUUID:    companyUUID,
		}
		if member.Queue == "" {
			member.Queue = event.QueueUUID
		}
		if _, memberErr := ce.ds.UpsertQueueMemberWaiting(ctx, member); memberErr != nil {
			ce.logger.Warn("Failed to upsert queue member", zap.Error(memberErr), zap.String("call_uuid", event.CallUUID))
		}
	}
}

func (ce *CallcenterEngine) handleCallEnd(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-end event", zap.Error(err))
		return
	}

	if event.HangupCause == "LOSE_RACE" {
		ce.logger.Info("Processing LOSE_RACE call-end as terminal update", zap.String("call_uuid", event.CallUUID))
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	currentCall, err := ce.ds.GetCall(ctx, event.CallUUID)
	if err != nil {
		currentCall = nil
	}

	if shouldDelayQueueHangup(event, currentCall) {
		ce.logger.Info("Delaying queue hangup to confirm final state", zap.String("call_uuid", event.CallUUID), zap.String("hangup_cause", event.HangupCause), zap.String("cause", event.Cause))

		time.Sleep(3 * time.Second)

		confirmCtx, confirmCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer confirmCancel()

		confirmedCall, confirmErr := ce.ds.GetCall(confirmCtx, event.CallUUID)
		if confirmErr == nil && confirmedCall != nil {
			if confirmedCall.BridgedAt != nil || strings.EqualFold(confirmedCall.Status, "bridged") {
				ce.logger.Info("Skipping queue hangup after bridge confirmation", zap.String("call_uuid", event.CallUUID))
				return
			}
		}
	}

	updatedCall, err, hangupAttempts := ce.markCallHangupWithRetry(event)
	if err != nil {
		ce.logger.Warn("Failed to mark call as hangup", zap.Error(err), zap.String("call_uuid", event.CallUUID), zap.Int("attempts", hangupAttempts))
	}

	if strings.TrimSpace(event.QueueUUID) != "" && strings.TrimSpace(event.AgentExtension) != "" && strings.TrimSpace(event.Domain) != "" {
		if _, agentErr := ce.ds.RecordAgentCallEnd(ctx, event.AgentExtension+"@"+event.Domain, int64(event.TalkTimeSec), event.QueueUUID); agentErr != nil {
			ce.logger.Warn("Failed to record agent call end on hangup", zap.Error(agentErr), zap.String("call_uuid", event.CallUUID), zap.String("agent", event.AgentExtension+"@"+event.Domain), zap.String("queue_uuid", event.QueueUUID))
		}
	}

	if isQueueMemberEvent(event) || (currentCall != nil && strings.EqualFold(currentCall.CallType, "queue")) {
		if _, releaseErr := ce.ds.ReleaseAgentReservationsByCall(ctx, event.CallUUID); releaseErr != nil {
			ce.logger.Warn("Failed to release queue agent reservations on call-end", zap.Error(releaseErr), zap.String("call_uuid", event.CallUUID))
		}

		isCompleted := event.Cause == "completed" ||
			strings.EqualFold(event.HangupCause, "SUCCESS") ||
			strings.EqualFold(event.HangupCause, "NORMAL_CLEARING")

		memberUUID := event.CallUUID
		if isCompleted {
			ce.ds.MarkMemberCompleted(ctx, memberUUID, event.HangupCause)
		} else {
			abandonCause := event.Cause
			if abandonCause == "" {
				abandonCause = event.HangupCause
			}
			ce.ds.MarkMemberAbandoned(ctx, memberUUID, abandonCause)
		}
	}

	callForPublish := updatedCall
	if callForPublish == nil {
		if fallbackCall, getErr := ce.ds.GetCall(ctx, event.CallUUID); getErr == nil {
			callForPublish = fallbackCall
		}
	}
	if callForPublish != nil && event.Domain != "" && (event.CampaignType != "" || callForPublish.CampaignType != "") {
		ce.publishContactActivityAsync(callForPublish, "hangup")
	}

	body, err := json.Marshal(event)
	if err != nil {
		ce.logger.Warn("Failed to marshal contact activity payload", zap.Error(err), zap.String("call_uuid", event.CallUUID))
		return
	}

	go func(callUUID string, requestBody []byte) {
		endpointCtx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		defer cancel()

		if postErr := ce.postCallActivity(endpointCtx, requestBody); postErr != nil {
			ce.logger.Warn("Failed to publish contact activity", zap.Error(postErr), zap.String("call_uuid", callUUID))
		}
	}(event.CallUUID, body)

	ce.logger.Info("Call ended", zap.String("call_uuid", event.CallUUID), zap.String("hangup_cause", event.HangupCause))
}

func (ce *CallcenterEngine) markCallHangupWithRetry(event CallEvent) (*mongodb.LiveCall, error, int) {
	const maxRetries = 2
	const sleepSeconds = 5
	const totalAttempts = maxRetries + 1

	var lastErr error
	for attempt := 1; attempt <= totalAttempts; attempt++ {
		attemptCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		updatedCall, err := ce.ds.MarkCallHangup(attemptCtx, event.CallUUID, event.HangupCause, event.Cause)
		cancel()

		if err == nil {
			if attempt > 1 {
				ce.logger.Info("Call hangup retry succeeded", zap.String("call_uuid", event.CallUUID), zap.Int("attempts", attempt))
			}
			return updatedCall, nil, attempt
		}

		lastErr = err
		if !isNoDocumentsError(err) || attempt == totalAttempts {
			return nil, lastErr, attempt
		}

		ce.logger.Warn(
			"Call hangup document missing; retrying",
			zap.Error(err),
			zap.String("call_uuid", event.CallUUID),
			zap.Int("retry_attempt", attempt),
			zap.Int("max_retries", maxRetries),
			zap.Int("sleep_seconds", sleepSeconds),
			zap.String("reason", "no_documents"),
		)
		time.Sleep(time.Duration(sleepSeconds) * time.Second)
	}

	return nil, lastErr, totalAttempts
}

func conferenceLookupIdentifiers(event CallEvent) []string {
	candidates := []string{
		strings.TrimSpace(event.CallUUID),
		strings.TrimSpace(event.ConferenceID),
		strings.TrimSpace(event.BLegUUID),
		strings.TrimSpace(event.ChannelUUID),
		strings.TrimSpace(event.ChangedMember.UniqueID),
	}

	seen := make(map[string]struct{}, len(candidates)*2)
	identifiers := make([]string, 0, len(candidates)*2)

	appendIdentifier := func(value string) {
		value = strings.TrimSpace(value)
		if value == "" {
			return
		}
		if _, ok := seen[value]; ok {
			return
		}
		seen[value] = struct{}{}
		identifiers = append(identifiers, value)
	}

	for _, candidate := range candidates {
		appendIdentifier(candidate)
		if !strings.Contains(candidate, "_") {
			continue
		}

		for _, part := range strings.Split(candidate, "_") {
			part = strings.TrimSpace(part)
			if uuidLikePattern.MatchString(part) {
				appendIdentifier(part)
			}
		}
	}

	return identifiers
}

func conferenceCallIsEnded(call *mongodb.LiveCall) bool {
	if call == nil {
		return false
	}

	return call.EndedAt != nil || strings.EqualFold(strings.TrimSpace(call.Status), "hangup")
}

func (ce *CallcenterEngine) getConferenceLiveCall(ctx context.Context, event CallEvent) (*mongodb.LiveCall, error) {
	candidates := []string{
		strings.TrimSpace(event.CallUUID),
		strings.TrimSpace(event.ConferenceID),
	}

	seen := make(map[string]struct{}, len(candidates))
	for _, candidate := range candidates {
		if candidate == "" {
			continue
		}
		if _, ok := seen[candidate]; ok {
			continue
		}
		seen[candidate] = struct{}{}

		call, err := ce.ds.GetCall(ctx, candidate)
		if err == nil {
			return call, nil
		}
		if !isNoDocumentsError(err) {
			return nil, err
		}
	}

	return nil, nil
}

func (ce *CallcenterEngine) closeConferenceLiveCalls(ctx context.Context, event CallEvent, hangupCause string, cause string) (bool, int64) {
	updatedDirect := false
	var conferenceRowsClosed int64

	callUUID := strings.TrimSpace(event.CallUUID)
	if callUUID != "" {
		if _, err := ce.ds.MarkCallHangup(ctx, callUUID, hangupCause, cause); err == nil {
			updatedDirect = true
		} else if !errors.Is(err, mongo.ErrNoDocuments) {
			ce.logger.Warn("Failed to mark conference call as hangup", zap.Error(err), zap.String("call_uuid", callUUID))
		}
	}

	for _, identifier := range conferenceLookupIdentifiers(event) {
		closedRows, err := ce.ds.MarkConferenceCallsHangupByUUID(ctx, identifier, hangupCause, cause)
		if err != nil {
			ce.logger.Warn(
				"Failed to mark conference call variants as hangup",
				zap.Error(err),
				zap.String("call_uuid", callUUID),
				zap.String("conference_lookup_id", identifier),
			)
			continue
		}
		conferenceRowsClosed += closedRows
	}

	return updatedDirect, conferenceRowsClosed
}

func (ce *CallcenterEngine) handleConferenceEnd(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse conference-end event", zap.Error(err))
		return
	}

	if len(conferenceLookupIdentifiers(event)) == 0 {
		ce.logger.Warn("conference-end event missing identifiers, skipping")
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	updatedDirect, updatedCount := ce.closeConferenceLiveCalls(ctx, event, event.HangupCause, event.Cause)

	if !updatedDirect && updatedCount == 0 {
		ce.logger.Warn("No matching conference live call found to close", zap.String("call_uuid", event.CallUUID))
		return
	}

	ce.logger.Info(
		"Conference ended and live calls updated",
		zap.String("call_uuid", event.CallUUID),
		zap.Bool("updated_direct", updatedDirect),
		zap.Int64("conference_rows_closed", updatedCount),
		zap.String("hangup_cause", event.HangupCause),
	)
}

func (ce *CallcenterEngine) handleConferenceUpdate(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse conference-update event", zap.Error(err))
		return
	}

	action := strings.ToLower(strings.TrimSpace(event.ConferenceAction))
	if action == "" {
		return
	}

	switch action {
	case "add-member":
		// handled below
	case "del-member", "delete-member", "remove-member", "member-del", "conference-destroy", "destroy", "end":
		terminalAction := action == "conference-destroy" || action == "destroy" || action == "end"
		if !terminalAction && event.ConferenceMemberCount > 1 {
			return
		}

		if len(conferenceLookupIdentifiers(event)) == 0 {
			ce.logger.Warn(
				"conference-update terminal action missing identifiers; skipping close",
				zap.String("conference_action", event.ConferenceAction),
				zap.String("conference_id", event.ConferenceID),
			)
			return
		}

		hangupCause := strings.TrimSpace(event.HangupCause)
		if hangupCause == "" {
			hangupCause = "NORMAL_CLEARING"
		}
		cause := strings.TrimSpace(event.Cause)
		if cause == "" {
			cause = "conference_update_terminal"
		}

		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		currentConferenceCall, getErr := ce.getConferenceLiveCall(ctx, event)
		if getErr != nil {
			ce.logger.Warn(
				"Failed to load conference live call before terminal conference-update handling",
				zap.Error(getErr),
				zap.String("conference_action", event.ConferenceAction),
				zap.String("conference_id", event.ConferenceID),
				zap.String("call_uuid", event.CallUUID),
			)
		} else if conferenceCallIsEnded(currentConferenceCall) {
			ce.logger.Info(
				"Ignoring stale terminal conference-update after conference end",
				zap.String("conference_action", event.ConferenceAction),
				zap.String("conference_id", event.ConferenceID),
				zap.String("call_uuid", event.CallUUID),
			)
			return
		}

		updatedDirect, updatedCount := ce.closeConferenceLiveCalls(ctx, event, hangupCause, cause)
		if !updatedDirect && updatedCount == 0 {
			ce.logger.Warn(
				"No matching conference live call found to close from conference-update",
				zap.String("conference_action", event.ConferenceAction),
				zap.String("conference_id", event.ConferenceID),
				zap.String("call_uuid", event.CallUUID),
			)
			return
		}

		ce.logger.Info(
			"Conference terminal update applied",
			zap.String("conference_action", event.ConferenceAction),
			zap.String("conference_id", event.ConferenceID),
			zap.String("call_uuid", event.CallUUID),
			zap.Int("conference_member_count", event.ConferenceMemberCount),
			zap.Bool("updated_direct", updatedDirect),
			zap.Int64("conference_rows_closed", updatedCount),
			zap.String("hangup_cause", hangupCause),
			zap.String("cause", cause),
		)
		return
	default:
		return
	}

	if event.ConferenceMemberCount < 3 {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	conferenceID := strings.TrimSpace(event.ConferenceID)
	if conferenceID == "" {
		conferenceID = strings.TrimSpace(event.CallUUID)
	}
	conferenceCallUUID := strings.TrimSpace(event.CallUUID)
	if conferenceCallUUID == "" {
		conferenceCallUUID = conferenceID
	}
	if conferenceCallUUID != "" {
		liveCall := &mongodb.LiveCall{
			CallUUID:              conferenceCallUUID,
			BLegUUID:              event.BLegUUID,
			SIPCallID:             event.SIPCallID,
			CallerNumber:          normalizeOutboundCallEvent(event),
			CallerName:            event.CallerName,
			CalledNumber:          event.CalledNumber,
			From:                  event.From,
			To:                    event.To,
			Domain:                event.Domain,
			DidNumber:             event.DidNumber,
			ForwardType:           event.ForwardType,
			ForwardValue:          event.ForwardValue,
			ForwardName:           event.ForwardName,
			CampaignType:          event.CampaignType,
			CampaignName:          event.CampaignName,
			CampaignUUID:          event.CampaignUUID,
			CampaignNumberUUID:    event.CampaignNumberUUID,
			ContactUUID:           event.ContactUUID,
			ContactName:           event.ContactName,
			CallType:              event.CallType,
			AgentExtension:        event.AgentExtension,
			AgentName:             event.AgentName,
			AgentStatus:           "Answered",
			AIAgentStatus:         event.AIAgentStatus,
			ContextPath:           event.ContextPath,
			CurrentContext:        event.CurrentContext,
			ConferenceMembers:     event.ConferenceMembers,
			ConferenceMemberCount: event.ConferenceMemberCount,
			ConferenceID:          conferenceID,
		}
		if liveCall.CallType == "" {
			liveCall.CallType = "conference"
		}
		if liveCall.CurrentContext == "" {
			liveCall.CurrentContext = "conference"
		}
		if len(liveCall.ContextPath) == 0 {
			liveCall.ContextPath = []string{"conference"}
		}

		if _, err := ce.ds.MarkCallAnswered(ctx, conferenceCallUUID, liveCall); err != nil {
			ce.logger.Warn(
				"Failed to upsert active conference live call",
				zap.Error(err),
				zap.String("conference_id", conferenceID),
				zap.String("call_uuid", conferenceCallUUID),
			)
		} else {
			ce.logger.Info(
				"Active conference live call upserted",
				zap.String("conference_id", conferenceID),
				zap.String("call_uuid", conferenceCallUUID),
				zap.Int("conference_member_count", event.ConferenceMemberCount),
			)
		}
	}

	memberUniqueID := strings.TrimSpace(event.ChangedMember.UniqueID)
	if memberUniqueID == "" {
		ce.logger.Warn(
			"conference-update add-member missing changed_member.uniqueId; skipping merge cleanup",
			zap.String("conference_id", event.ConferenceID),
			zap.String("call_uuid", event.CallUUID),
		)
		return
	}

	closedRows, err := ce.ds.MarkNonConferenceCallHangupByMemberUUID(
		ctx,
		memberUniqueID,
		strings.TrimSpace(event.Domain),
		"CONFERENCE_MERGE",
		"CONFERENCE_MERGE",
	)
	if err != nil {
		ce.logger.Warn(
			"Failed to mark merged member live calls as hangup",
			zap.Error(err),
			zap.String("conference_id", event.ConferenceID),
			zap.String("member_unique_id", memberUniqueID),
		)
		return
	}

	ce.logger.Info(
		"Conference add-member cleanup applied",
		zap.String("conference_id", event.ConferenceID),
		zap.String("call_uuid", event.CallUUID),
		zap.String("member_unique_id", memberUniqueID),
		zap.Int64("rows_closed", closedRows),
	)
}

func (ce *CallcenterEngine) handleCallUpdate(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-update event", zap.Error(err))
		return
	}

	if event.CallUUID == "" {
		ce.logger.Warn("call-update event missing call_uuid, skipping")
		return
	}

	normalizeRoutingEvent(&event)
	clearQueuePreBridgeAgentFields(&event)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Resolve company UUID from domain when available
	var companyUUID primitive.ObjectID
	// if event.Domain != "" {
	// 	id, err := ce.ds.GetCompanyUUIDByDomain(ctx, event.Domain)
	// 	if err != nil {
	// 		ce.logger.Debug("Could not resolve company for domain", zap.String("domain", event.Domain))
	// 	} else {
	// 		companyUUID = id
	// 	}
	// }

	liveCall := &mongodb.LiveCall{
		BLegUUID:              event.BLegUUID,
		SIPCallID:             event.SIPCallID,
		CallerNumber:          event.CallerNumber,
		CallerName:            event.CallerName,
		CalledNumber:          event.CalledNumber,
		From:                  event.From,
		To:                    event.To,
		Domain:                event.Domain,
		DidNumber:             event.DidNumber,
		ForwardType:           event.ForwardType,
		ForwardValue:          event.ForwardValue,
		ForwardName:           event.ForwardName,
		CampaignType:          event.CampaignType,
		CampaignName:          event.CampaignName,
		CampaignUUID:          event.CampaignUUID,
		CampaignNumberUUID:    event.CampaignNumberUUID,
		ContactUUID:           event.ContactUUID,
		ContactName:           event.ContactName,
		CallType:              event.CallType,
		Status:                event.Status,
		AgentExtension:        event.AgentExtension,
		AgentName:             event.AgentName,
		AgentStatus:           event.AgentStatus,
		AIAgentStatus:         event.AIAgentStatus,
		ContextPath:           event.ContextPath,
		CurrentContext:        event.CurrentContext,
		ConferenceMembers:     event.ConferenceMembers,
		ConferenceMemberCount: event.ConferenceMemberCount,
		CompanyUUID:           companyUUID,
	}

	_, err := ce.ds.UpdateCallEnrichment(ctx, event.CallUUID, liveCall)
	if err != nil {
		ce.logger.Warn("Failed to update call enrichment", zap.Error(err), zap.String("call_uuid", event.CallUUID))
	}

	ce.logger.Info("Call B-leg enrichment applied", zap.String("call_uuid", event.CallUUID), zap.String("domain", event.Domain))
}

func (ce *CallcenterEngine) handleCallRinging(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-ringing event", zap.Error(err))
		return
	}

	if event.CallUUID == "" {
		ce.logger.Warn("call-ringing event missing call_uuid, skipping")
		return
	}

	normalizeRoutingEvent(&event)
	clearQueuePreBridgeAgentFields(&event)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	currentCall, getErr := ce.ds.GetCall(ctx, event.CallUUID)
	if ce.shouldSkipDomainGatedUpsertCreate(ctx, "call-ringing", event.CallUUID, event.Domain, currentCall) {
		return
	}
	currentContext := strings.ToLower(strings.TrimSpace(event.CurrentContext))
	if currentContext == "" && len(event.ContextPath) > 0 {
		currentContext = strings.ToLower(strings.TrimSpace(event.ContextPath[len(event.ContextPath)-1]))
	}
	aiHandoffDetected := false
	if currentCall != nil {
		for _, ctxName := range currentCall.ContextPath {
			if strings.EqualFold(strings.TrimSpace(ctxName), "ai") {
				if currentContext != "ai" {
					aiHandoffDetected = true
				}
				break
			}
		}
	}
	if getErr == nil && currentCall != nil {
		if strings.EqualFold(currentCall.CallType, "ai") || strings.EqualFold(currentCall.ForwardType, "AI") {
			if !aiHandoffDetected &&
				(currentCall.AnsweredAt != nil ||
					strings.EqualFold(currentCall.Status, "answered") ||
					strings.EqualFold(currentCall.AgentStatus, "Connected")) {
				ce.logger.Info("Skipping stale AI call-ringing after answer",
					zap.String("call_uuid", event.CallUUID),
					zap.String("current_status", currentCall.Status),
					zap.String("current_agent_status", currentCall.AgentStatus),
				)
				return
			}
		}
	}

	aiAgentStatus := event.AIAgentStatus
	if currentCall != nil {
		for _, ctxName := range currentCall.ContextPath {
			if strings.EqualFold(strings.TrimSpace(ctxName), "ai") {
				if currentContext != "ai" {
					aiAgentStatus = "Transferred"
				}
				break
			}
		}
	}

	// Resolve company UUID from domain when available
	var companyUUID primitive.ObjectID
	// if event.Domain != "" {
	// 	id, err := ce.ds.GetCompanyUUIDByDomain(ctx, event.Domain)
	// 	if err != nil {
	// 		ce.logger.Debug("Could not resolve company for domain", zap.String("domain", event.Domain))
	// 	} else {
	// 		companyUUID = id
	// 	}
	// }

	agentStatus := event.AgentStatus
	if agentStatus == "" && event.AIAgentStatus == "" && (event.AgentExtension != "" || event.AgentName != "") {
		agentStatus = "Ringing"
	}

	liveCall := &mongodb.LiveCall{
		BLegUUID:           event.BLegUUID,
		SIPCallID:          event.SIPCallID,
		CallerNumber:       event.CallerNumber,
		CalledNumber:       event.CalledNumber,
		From:               event.From,
		To:                 event.To,
		Domain:             event.Domain,
		DidNumber:          event.DidNumber,
		ForwardType:        event.ForwardType,
		ForwardValue:       event.ForwardValue,
		ForwardName:        event.ForwardName,
		CampaignType:       event.CampaignType,
		CampaignName:       event.CampaignName,
		CampaignUUID:       event.CampaignUUID,
		CampaignNumberUUID: event.CampaignNumberUUID,
		CallType:           event.CallType,
		Direction:          event.Direction,
		CallDialed:         isDialedDirection(event.Direction),
		ContactUUID:        event.ContactUUID,
		ContactName:        event.ContactName,
		AgentExtension:     event.AgentExtension,
		AgentName:          event.AgentName,
		AgentStatus:        agentStatus,
		AIAgentStatus:      aiAgentStatus,
		ContextPath:        event.ContextPath,
		CurrentContext:     event.CurrentContext,
		CompanyUUID:        companyUUID,
	}

	_, err := ce.ds.UpsertCallRinging(ctx, event.CallUUID, liveCall)
	if err != nil {
		ce.logger.Warn("Failed to upsert call ringing", zap.Error(err), zap.String("call_uuid", event.CallUUID))
	}

	ce.logger.Info("Call ringing", zap.String("call_uuid", event.CallUUID), zap.String("agent_extension", event.AgentExtension), zap.String("agent_name", event.AgentName), zap.String("domain", event.Domain))
}

func (ce *CallcenterEngine) handleCallWaiting(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-waiting event", zap.Error(err))
		return
	}

	if event.CallUUID == "" {
		ce.logger.Warn("call-waiting event missing call_uuid, skipping")
		return
	}

	normalizeRoutingEvent(&event)
	clearQueuePreBridgeAgentFields(&event)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if ce.shouldSkipDomainGatedUpsertCreate(ctx, "call-waiting", event.CallUUID, event.Domain, nil) {
		return
	}

	var companyUUID primitive.ObjectID
	// if event.Domain != "" {
	// 	id, err := ce.ds.GetCompanyUUIDByDomain(ctx, event.Domain)
	// 	if err != nil {
	// 		ce.logger.Debug("Could not resolve company for domain", zap.String("domain", event.Domain))
	// 	} else {
	// 		companyUUID = id
	// 	}
	// }

	var queueUUID primitive.ObjectID
	if event.QueueUUID != "" {
		if id, err := primitive.ObjectIDFromHex(event.QueueUUID); err == nil {
			queueUUID = id
		}
	}
	if queueUUID.IsZero() && event.Queue != "" {
		if id, err := primitive.ObjectIDFromHex(event.Queue); err == nil {
			queueUUID = id
		}
	}

	liveCall := &mongodb.LiveCall{
		BLegUUID:           event.BLegUUID,
		CallerNumber:       event.CallerNumber,
		CalledNumber:       event.CalledNumber,
		From:               event.From,
		To:                 event.To,
		Domain:             event.Domain,
		DidNumber:          event.DidNumber,
		ForwardType:        event.ForwardType,
		ForwardValue:       event.ForwardValue,
		ForwardName:        event.ForwardName,
		CampaignType:       event.CampaignType,
		CampaignName:       event.CampaignName,
		CampaignUUID:       event.CampaignUUID,
		CampaignNumberUUID: event.CampaignNumberUUID,
		CallType:           "queue",
		Direction:          event.Direction,
		ContactUUID:        event.ContactUUID,
		ContactName:        event.ContactName,
		AgentExtension:     "",
		AgentName:          "",
		AgentStatus:        "",
		AIAgentStatus:      event.AIAgentStatus,
		ContextPath:        event.ContextPath,
		CurrentContext:     event.CurrentContext,
		CompanyUUID:        companyUUID,
		QueueUUID:          queueUUID,
		Status:             "waiting",
	}

	_, err := ce.ds.UpsertCallWaiting(ctx, event.CallUUID, liveCall)
	if err != nil {
		ce.logger.Warn("Failed to upsert call waiting", zap.Error(err), zap.String("call_uuid", event.CallUUID))
		return
	}

	ce.logger.Info("Call waiting in queue", zap.String("call_uuid", event.CallUUID), zap.String("queue_uuid", event.QueueUUID), zap.String("forward_value", event.ForwardValue))
}

func (ce *CallcenterEngine) updateCallAgentStatusFromEvent(event CallEvent, fallbackAgentStatus string, fallbackCallStatus string) {
	if event.CallUUID == "" {
		ce.logger.Warn("agent status event missing call_uuid, skipping")
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	agentStatus := event.AgentStatus
	if agentStatus == "" {
		agentStatus = fallbackAgentStatus
	}

	callStatus := event.Status
	if callStatus == "" {
		callStatus = fallbackCallStatus
	}

	liveCall := &mongodb.LiveCall{
		AgentExtension: event.AgentExtension,
		AgentName:      event.AgentName,
		AgentStatus:    agentStatus,
		AIAgentStatus:  event.AIAgentStatus,
		Status:         callStatus,
	}

	_, err := ce.ds.UpdateLiveCallAgentStatus(ctx, event.CallUUID, liveCall)
	if err != nil {
		ce.logger.Warn("Failed to update call agent status", zap.Error(err), zap.String("call_uuid", event.CallUUID), zap.String("agent_status", agentStatus), zap.String("status", callStatus))
		return
	}

	ce.logger.Info("Updated call agent status from event", zap.String("call_uuid", event.CallUUID), zap.String("agent_status", agentStatus), zap.String("status", callStatus))
}

func (ce *CallcenterEngine) handleCallHold(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-hold event", zap.Error(err))
		return
	}

	ce.updateCallAgentStatusFromEvent(event, "On Hold", "on_hold")
}

func (ce *CallcenterEngine) handleCallUnhold(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-unhold event", zap.Error(err))
		return
	}

	ce.updateCallAgentStatusFromEvent(event, "Answered", "bridged")
}

func (ce *CallcenterEngine) handleCallBridge(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-bridge event", zap.Error(err))
		return
	}

	if event.CallUUID == "" {
		ce.logger.Warn("call-bridge event missing call_uuid, skipping")
		return
	}

	normalizeRoutingEvent(&event)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Resolve company UUID from domain when available
	var companyUUID primitive.ObjectID
	// if event.Domain != "" {
	// 	id, err := ce.ds.GetCompanyUUIDByDomain(ctx, event.Domain)
	// 	if err != nil {
	// 		ce.logger.Debug("Could not resolve company for domain", zap.String("domain", event.Domain))
	// 	} else {
	// 		companyUUID = id
	// 	}
	// }

	// Determine agent_status from event status (if available)
	agentStatus := event.AgentStatus
	if agentStatus == "" {
		if event.AIAgentStatus != "" && event.AgentExtension == "" && event.AgentName == "" {
			agentStatus = ""
		} else if event.Status == "answered" {
			agentStatus = "Answered"
		} else if event.Status == "ringing" {
			agentStatus = "Ringing"
		}
	}

	callerNumber := normalizeOutboundCallEvent(event)

	liveCall := &mongodb.LiveCall{
		BLegUUID:           event.BLegUUID,
		SIPCallID:          event.SIPCallID,
		AnsweredBy:         event.AnsweredBy,
		CallerNumber:       callerNumber,
		CalledNumber:       event.CalledNumber,
		From:               event.From,
		To:                 event.To,
		Domain:             event.Domain,
		DidNumber:          event.DidNumber,
		ForwardType:        event.ForwardType,
		ForwardValue:       event.ForwardValue,
		ForwardName:        event.ForwardName,
		CampaignType:       event.CampaignType,
		CampaignName:       event.CampaignName,
		CampaignUUID:       event.CampaignUUID,
		CampaignNumberUUID: event.CampaignNumberUUID,
		CallType:           event.CallType,
		ContactUUID:        event.ContactUUID,
		ContactName:        event.ContactName,
		AgentExtension:     event.AgentExtension,
		AgentName:          event.AgentName,
		AgentStatus:        agentStatus,
		AIAgentStatus:      event.AIAgentStatus,
		ContextPath:        event.ContextPath,
		CurrentContext:     event.CurrentContext,
		CompanyUUID:        companyUUID,
	}

	updatedCall, err := ce.ds.EnrichCallOnBridge(ctx, event.CallUUID, liveCall)
	if err != nil {
		ce.logger.Warn("Failed to enrich call on bridge", zap.Error(err), zap.String("call_uuid", event.CallUUID))
	}
	if updatedCall != nil && (event.CampaignType != "" || updatedCall.CampaignType != "") {
		if event.CampaignType == "PROGRESSIVE" || event.CampaignType == "PREVIEW" {
			ce.publishContactActivityAsync(updatedCall, "Completed")
		} else {
			ce.publishContactActivityAsync(updatedCall, "Bridged")
		}
	}
	ce.logger.Info("Call bridged", zap.String("call_uuid", event.CallUUID), zap.String("answered_by", event.AnsweredBy), zap.String("domain", event.Domain))
}

func (ce *CallcenterEngine) handleCallAnswered(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-answered event", zap.Error(err))
		return
	}

	if event.CallUUID == "" {
		ce.logger.Warn("call-answered event missing call_uuid, skipping")
		return
	}

	normalizeRoutingEvent(&event)
	clearQueuePreBridgeAgentFields(&event)
	clearSelfRingingAgentFields(&event)

	if strings.EqualFold(event.CallType, "public") {
		ce.logger.Info("Skipping public call-answered event", zap.String("call_uuid", event.CallUUID))
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	currentCall, _ := ce.ds.GetCall(ctx, event.CallUUID)
	if ce.shouldSkipDomainGatedUpsertCreate(ctx, "call-answered", event.CallUUID, event.Domain, currentCall) {
		return
	}

	currentContext := strings.ToLower(strings.TrimSpace(event.CurrentContext))
	aiAgentStatus := event.AIAgentStatus
	if currentCall != nil {
		for _, ctxName := range currentCall.ContextPath {
			if strings.EqualFold(strings.TrimSpace(ctxName), "ai") {
				if currentContext != "ai" {
					aiAgentStatus = "Transferred"
				}
				break
			}
		}
	}

	// Resolve company UUID from domain when available
	var companyUUID primitive.ObjectID
	// if event.Domain != "" {
	// 	id, err := ce.ds.GetCompanyUUIDByDomain(ctx, event.Domain)
	// 	if err != nil {
	// 		ce.logger.Debug("Could not resolve company for domain", zap.String("domain", event.Domain))
	// 	} else {
	// 		companyUUID = id
	// 	}
	// }

	callerNumber := normalizeOutboundCallEvent(event)

	liveCall := &mongodb.LiveCall{
		BLegUUID:           event.BLegUUID,
		SIPCallID:          event.SIPCallID,
		CallerNumber:       callerNumber,
		CalledNumber:       event.CalledNumber,
		From:               event.From,
		To:                 event.To,
		Domain:             event.Domain,
		ForwardType:        event.ForwardType,
		ForwardValue:       event.ForwardValue,
		ForwardName:        event.ForwardName,
		CallType:           event.CallType,
		DidNumber:          event.DidNumber,
		CampaignType:       event.CampaignType,
		CampaignName:       event.CampaignName,
		CampaignUUID:       event.CampaignUUID,
		CampaignNumberUUID: event.CampaignNumberUUID,
		ContactUUID:        event.ContactUUID,
		ContactName:        event.ContactName,
		AgentExtension:     event.AgentExtension,
		AgentName:          event.AgentName,
		AgentStatus: func() string {
			if event.AgentStatus != "" {
				return event.AgentStatus
			}
			if event.AIAgentStatus != "" && event.AgentExtension == "" && event.AgentName == "" {
				return ""
			}
			return "Answered"
		}(),
		AIAgentStatus:  aiAgentStatus,
		ContextPath:    event.ContextPath,
		CurrentContext: event.CurrentContext,
		CompanyUUID:    companyUUID,
	}

	// Mark the call as answered and enrich with details
	_, err := ce.ds.MarkCallAnswered(ctx, event.CallUUID, liveCall)
	if err != nil {
		ce.logger.Warn("Failed to mark call answered", zap.Error(err), zap.String("call_uuid", event.CallUUID))
	}
	// send for call presence
	body, err := json.Marshal(event)
	if err != nil {
		ce.logger.Warn("Failed to marshal contact activity payload", zap.Error(err), zap.String("call_uuid", event.CallUUID))
		return
	}

	go func(callUUID string, requestBody []byte) {
		endpointCtx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		defer cancel()

		if postErr := ce.postCallActivity(endpointCtx, requestBody); postErr != nil {
			ce.logger.Warn("Failed to publish contact activity", zap.Error(postErr), zap.String("call_uuid", callUUID))
		}
	}(event.CallUUID, body)

	ce.logger.Info("Call answered", zap.String("call_uuid", event.CallUUID), zap.String("caller_number", event.CallerNumber), zap.String("call_type", event.CallType))
}

func (ce *CallcenterEngine) handleMemberOffered(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse member-offered event", zap.Error(err))
		return
	}

	if event.CallUUID == "" {
		ce.logger.Warn("member-offered event missing call_uuid, skipping")
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	offeredAgent := resolveOfferedAgent(event)
	updatedMember, memberErr := ce.ds.MarkMemberOfferedWithAssignment(ctx, event.CallUUID, offeredAgent)
	if memberErr != nil {
		ce.logger.Warn("Failed to persist member offered assignment",
			zap.Error(memberErr),
			zap.String("call_uuid", event.CallUUID),
			zap.String("offered_agent", offeredAgent),
		)
	} else if updatedMember == nil {
		recovered := false
		member := &mongodb.Member{
			UUID:           event.CallUUID,
			SessionUUID:    event.CallUUID,
			CallerUniqueID: event.CallUUID,
			Queue:          event.Queue,
			CallerName:     event.CallerName,
			CallerNumber:   event.CallerNumber,
			ChannelUUID:    event.ChannelUUID,
			SIPCallID:      event.SIPCallID,
		}
		if member.Queue == "" {
			member.Queue = event.QueueUUID
		}
		if event.QueueUUID != "" {
			if parsedQueueUUID, parseErr := primitive.ObjectIDFromHex(event.QueueUUID); parseErr == nil {
				member.QueueUUID = parsedQueueUUID
			}
		}
		if event.Domain != "" {
			if companyUUID, companyErr := ce.ds.GetCompanyUUIDByDomain(ctx, event.Domain); companyErr == nil {
				member.CompanyUUID = companyUUID
			}
		}

		if _, upsertErr := ce.ds.UpsertQueueMemberWaiting(ctx, member); upsertErr != nil {
			ce.logger.Warn("Failed to upsert member during offered-state recovery",
				zap.Error(upsertErr),
				zap.String("call_uuid", event.CallUUID),
				zap.String("queue", member.Queue),
				zap.String("offered_agent", offeredAgent),
			)
		} else {
			retryMember, retryErr := ce.ds.MarkMemberOfferedWithAssignment(ctx, event.CallUUID, offeredAgent)
			if retryErr != nil {
				ce.logger.Warn("Failed to mark member offered during recovery retry",
					zap.Error(retryErr),
					zap.String("call_uuid", event.CallUUID),
					zap.String("queue", member.Queue),
					zap.String("offered_agent", offeredAgent),
				)
			} else if retryMember != nil {
				recovered = true
			}
		}

		ce.logger.Warn("Recovered missing member for offered-state persistence",
			zap.String("call_uuid", event.CallUUID),
			zap.String("queue", member.Queue),
			zap.String("offered_agent", offeredAgent),
			zap.Bool("recovered", recovered),
		)
	}

	normalizedStrategy := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(event.Strategy), "_", "-"))
	if normalizedStrategy != "ring-all" {

		receivingAgent := normalizeQueueAgentName(event.AgentExtension, event.Domain)

		if _, err := ce.ds.UpdateAgentState(ctx, receivingAgent, "Receiving", event.QueueUUID); err != nil {
			ce.logger.Warn("Failed to set agent Receiving from member-offered",
				zap.Error(err),
				zap.String("call_uuid", event.CallUUID),
				zap.String("agent", receivingAgent),
				zap.String("extension", event.AgentExtension),
				zap.String("queue", event.QueueUUID),
			)

		}
		ce.logger.Info("Set agent Receiving from member-offered",
			zap.String("call_uuid", event.CallUUID),
			zap.String("agent", receivingAgent),
			zap.String("extension", event.AgentExtension),
			zap.String("queue", event.QueueUUID),
		)
	}
	return
}

func (ce *CallcenterEngine) handleBridgeFailed(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse bridge-failed event", zap.Error(err))
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if _, releaseErr := ce.ds.ReleaseAgentReservationsByCall(ctx, event.CallUUID); releaseErr != nil {
		ce.logger.Warn("Failed to release agent reservations on bridge-failed",
			zap.Error(releaseErr),
			zap.String("call_uuid", event.CallUUID),
			zap.String("queue", event.Queue),
		)
	}

	targetMemberUUID := strings.TrimSpace(event.CallUUID)
	previousStatus := ""

	if targetMemberUUID == "" {
		ce.logger.Info("bridge-failed member requeue skipped (missing call_uuid)",
			zap.String("queue", event.Queue),
			zap.String("sip_call_id", event.SIPCallID),
		)
		return
	}

	existingMember, getErr := ce.ds.GetMember(ctx, targetMemberUUID)
	if getErr == nil && existingMember != nil {
		previousStatus = existingMember.Status
	}

	updatedMember, err := ce.ds.MarkMemberWaitingAfterBridgeFailed(ctx, targetMemberUUID)
	if err != nil {
		ce.logger.Warn("Failed to requeue member on bridge-failed",
			zap.Error(err),
			zap.String("call_uuid", event.CallUUID),
			zap.String("member_uuid", targetMemberUUID),
			zap.String("queue", event.Queue),
		)
		return
	}

	if updatedMember == nil {
		ce.logger.Info("bridge-failed member requeue skipped (member not updatable)",
			zap.String("call_uuid", event.CallUUID),
			zap.String("member_uuid", targetMemberUUID),
			zap.String("queue", event.Queue),
			zap.String("status", event.Status),
		)
		return
	}

	ce.logger.Info("bridge-failed member requeued",
		zap.String("call_uuid", event.CallUUID),
		zap.String("member_uuid", updatedMember.UUID),
		zap.String("queue", event.Queue),
		zap.String("previous_status", previousStatus),
		zap.String("new_status", updatedMember.Status),
	)
}

// handleQueueCallBridge handles queue-call-bridge events and updates live_calls record
func (ce *CallcenterEngine) handleQueueCallBridge(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse queue-call-bridge event", zap.Error(err))
		return
	}

	if event.CallUUID == "" {
		ce.logger.Warn("queue-call-bridge event missing call_uuid, skipping")
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// context_path comes as an array from esl-manager (e.g., ["public", "queue"])
	contextPathArray := event.ContextPath
	if contextPathArray == nil {
		contextPathArray = []string{}
	}

	// Determine status and agent status from event
	var status string
	var agentStatus string
	if event.Status == "answered" {
		status = "bridged" // Call is bridged to agent and agent has answered
		agentStatus = "Answered"
	} else {
		status = "ringing" // Call is ringing to agent
		agentStatus = "Ringing"
	}

	// Update live_calls record with bridge status and agent/context information
	now := time.Now()
	err := ce.ds.UpdateCallBridgeStatus(
		ctx,
		event.CallUUID,
		status,
		now,
		event.SIPCallID,
		event.AgentName,
		event.AgentExtension,
		agentStatus,
		contextPathArray,
		event.CurrentContext,
		event.ChannelUUID,
		event.BLegUUID,
	)
	if err != nil {
		ce.logger.Warn("Failed to update call bridge status in live_calls", zap.Error(err), zap.String("call_uuid", event.CallUUID))
		// Don't return - continue processing
	}
	agentName := ""
	if event.Status != "" && event.Status == "answered" {
		agentName = event.AgentExtension + "@" + event.Domain
		if _, agentErr := ce.ds.SetAgentOnCall(ctx, agentName, event.QueueUUID, event.CallUUID); agentErr != nil {
			ce.logger.Warn("Failed to set queue agent OnCall", zap.Error(agentErr), zap.String("call_uuid", event.CallUUID), zap.String("agent", event.Status), zap.String("queue", event.QueueUUID))
		}
	} else {
		ce.logger.Warn("Queue call bridged without resolvable agent identity", zap.String("call_uuid", event.CallUUID), zap.String("other_leg_channel", event.OtherLegChannel), zap.String("b_leg_uuid", event.BLegUUID))
	}

	memberUUID := event.CallUUID
	_, memberErr := ce.ds.UpdateMemberOnBridge(ctx, memberUUID, event.AgentName, event.AgentExtension, event.BLegUUID)
	if memberErr != nil && isNoDocumentsError(memberErr) {
		fallbackUUID, _ := ce.resolveQueueMemberUUID(ctx, event, []string{"offered", "waiting", "bridged"})
		if fallbackUUID != "" && fallbackUUID != memberUUID {
			memberUUID = fallbackUUID
			_, memberErr = ce.ds.UpdateMemberOnBridge(ctx, memberUUID, event.AgentName, event.AgentExtension, event.BLegUUID)
		}
	}
	if memberErr != nil {
		ce.logger.Warn("Failed to update member on bridge",
			zap.Error(memberErr),
			zap.String("call_uuid", event.CallUUID),
			zap.String("resolved_member_uuid", memberUUID),
		)
	}
	if event.Status == "answered" {
		currentCall, getErr := ce.ds.GetCall(ctx, event.CallUUID)
		if getErr != nil {
			ce.logger.Warn("Failed to load call for queue bridge contact activity", zap.Error(getErr), zap.String("call_uuid", event.CallUUID))
		} else if currentCall != nil && (event.CampaignType != "" || currentCall.CampaignType != "") {
			ce.publishContactActivityAsync(currentCall, "Completed")
		}
	}

	ce.logger.Info("Queue call bridged",
		zap.String("call_uuid", event.CallUUID),
		zap.String("agent", event.AgentName),
		zap.String("agent_status", event.Status),
		zap.String("agentName", agentName),
		zap.String("extension", event.AgentExtension),
		zap.String("queue", event.Queue),
		zap.String("context", event.CurrentContext),
	)
}

func (ce *CallcenterEngine) handleCallSentimentFinal(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-sentiment-final event", zap.Error(err))
		return
	}

	if event.CallUUID == "" || event.Sentiment == "" {
		ce.logger.Warn("call-sentiment-final missing call_uuid or sentiment, skipping",
			zap.String("call_uuid", event.CallUUID),
			zap.String("sentiment", event.Sentiment),
		)
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	shouldSkipBLeg, mappedCallUUID, resolveErr := ce.shouldSkipSentimentForBLeg(ctx, event.CallUUID)
	if resolveErr != nil {
		ce.logger.Warn("Failed to resolve B-leg sentiment mapping", zap.Error(resolveErr), zap.String("call_uuid", event.CallUUID))
	} else if shouldSkipBLeg {
		ce.logger.Info(
			"Skipping final sentiment for B-leg UUID",
			zap.String("b_leg_uuid", event.CallUUID),
			zap.String("mapped_a_leg_call_uuid", mappedCallUUID),
		)
		return
	}

	if _, err := ce.ds.UpdateCallSentiment(ctx, event.CallUUID, event.Sentiment, event.SentimentScores); err != nil {
		ce.logger.Warn("Failed to update final call sentiment", zap.Error(err), zap.String("call_uuid", event.CallUUID))
		return
	}

	ce.logger.Info("Updated final call sentiment", zap.String("call_uuid", event.CallUUID), zap.String("sentiment", event.Sentiment))
}

func (ce *CallcenterEngine) handleCallSentimentPartial(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-sentiment-partial event", zap.Error(err))
		return
	}

	if event.CallUUID == "" || event.Sentiment == "" {
		ce.logger.Warn("call-sentiment-partial missing call_uuid or sentiment, skipping",
			zap.String("call_uuid", event.CallUUID),
			zap.String("sentiment", event.Sentiment),
		)
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	shouldSkipBLeg, mappedCallUUID, resolveErr := ce.shouldSkipSentimentForBLeg(ctx, event.CallUUID)
	if resolveErr != nil {
		ce.logger.Warn("Failed to resolve B-leg sentiment mapping", zap.Error(resolveErr), zap.String("call_uuid", event.CallUUID))
	} else if shouldSkipBLeg {
		ce.logger.Info(
			"Skipping partial sentiment for B-leg UUID",
			zap.String("b_leg_uuid", event.CallUUID),
			zap.String("mapped_a_leg_call_uuid", mappedCallUUID),
		)
		return
	}

	if _, err := ce.ds.UpdateCallSentiment(ctx, event.CallUUID, event.Sentiment, event.SentimentScores); err != nil {
		ce.logger.Warn("Failed to update partial call sentiment", zap.Error(err), zap.String("call_uuid", event.CallUUID))
		return
	}

	ce.logger.Info("Updated partial call sentiment", zap.String("call_uuid", event.CallUUID), zap.String("sentiment", event.Sentiment))
}

func (ce *CallcenterEngine) handleCallTagsFinal(msg *nats.Msg) {
	var event CallEvent
	if err := json.Unmarshal(msg.Data, &event); err != nil {
		ce.logger.Error("Failed to parse call-tags-final event", zap.Error(err))
		return
	}

	if event.CallUUID == "" || (event.Sentiment == "" && event.Intent == "") {
		ce.logger.Warn("call-tags-final missing call_uuid and final analysis, skipping",
			zap.String("call_uuid", event.CallUUID),
			zap.String("sentiment", event.Sentiment),
			zap.String("intent", event.Intent),
		)
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	shouldSkipBLeg, mappedCallUUID, resolveErr := ce.shouldSkipSentimentForBLeg(ctx, event.CallUUID)
	if resolveErr != nil {
		ce.logger.Warn("Failed to resolve B-leg tag mapping", zap.Error(resolveErr), zap.String("call_uuid", event.CallUUID))
	} else if shouldSkipBLeg {
		ce.logger.Info(
			"Skipping final tags for B-leg UUID",
			zap.String("b_leg_uuid", event.CallUUID),
			zap.String("mapped_a_leg_call_uuid", mappedCallUUID),
		)
		return
	}

	if _, err := ce.ds.UpdateCallFinalAnalysis(ctx, event.CallUUID, event.Sentiment, event.SentimentScores, event.Intent, event.IntentConfidence); err != nil {
		ce.logger.Warn("Failed to update final call analysis", zap.Error(err), zap.String("call_uuid", event.CallUUID))
		return
	}

	ce.logger.Info("Updated final call analysis",
		zap.String("call_uuid", event.CallUUID),
		zap.String("sentiment", event.Sentiment),
		zap.String("intent", event.Intent),
	)
}
