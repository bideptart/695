package mongodb

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

// LiveCall operations

func shouldUnsetForwardRouting(call *LiveCall) bool {
	callType := strings.ToLower(call.CallType)
	forwardType := strings.ToUpper(call.ForwardType)

	return callType == "queue" || callType == "group" || forwardType == "QUEUE" || forwardType == "GROUP"
}

func shouldPreserveExistingStatus(existingStatus, incomingStatus string) bool {
	existing := strings.ToLower(strings.TrimSpace(existingStatus))
	incoming := strings.ToLower(strings.TrimSpace(incomingStatus))

	if incoming == "" || existing == "" {
		return false
	}

	lockedStatuses := map[string]bool{
		"answered": true,
		"bridged":  true,
		"on_hold":  true,
		"hangup":   true,
	}
	downgradeStatuses := map[string]bool{
		"ringing": true,
		"waiting": true,
	}

	return lockedStatuses[existing] && downgradeStatuses[incoming]
}

func aiAgentStatusRank(status string) int {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "connecting":
		return 1
	case "connected":
		return 2
	case "transferred":
		return 3
	default:
		return 0
	}
}

func shouldPreserveExistingAIAgentStatus(existingStatus, incomingStatus string) bool {
	incomingRank := aiAgentStatusRank(incomingStatus)
	if incomingRank == 0 {
		return false
	}

	return aiAgentStatusRank(existingStatus) > incomingRank
}

func applyCallPartyFields(target bson.M, call *LiveCall) {
	if call == nil {
		return
	}

	if call.From != nil && (strings.TrimSpace(call.From.Name) != "" || strings.TrimSpace(call.From.Number) != "") {
		target["from"] = call.From
	}
	if call.To != nil && (strings.TrimSpace(call.To.Name) != "" || strings.TrimSpace(call.To.Number) != "") {
		target["to"] = call.To
	}
}

func (d *DS) InsertCall(ctx context.Context, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	call.CreatedAt = time.Now()
	call.UpdatedAt = time.Now()
	call.Status = "ringing"

	result, err := collection.InsertOne(ctx, call)
	if err != nil {
		d.logger.Error("Failed to insert call", zap.Error(err), zap.String("call_uuid", call.CallUUID))
		return nil, err
	}

	call.ID = result.InsertedID.(primitive.ObjectID)
	d.logger.Info("Inserted call", zap.String("call_uuid", call.CallUUID), zap.String("queue", call.QueueUUID.Hex()))
	return call, nil
}

// UpsertCallFromPresence inserts or updates a call record on every CHANNEL_CREATE event.
// Immutable identity fields (caller, direction, timestamps) use $setOnInsert.
// Enrichment fields (forward_type, did_number, contact info) always update when non-empty,
// matching sip-presence cache behaviour where each event overwrites with the latest values.
func (d *DS) UpsertCallFromPresence(ctx context.Context, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	status := call.Status
	if status == "" {
		status = "created"
	}

	// Immutable fields — only written on first insert
	setOnInsert := bson.M{
		"direction":  call.Direction,
		"started_at": now,
		"created_at": now,
	}

	// Fields that update on every event (latest value wins)
	setFields := bson.M{
		"status":     status,
		"updated_at": now,
	}
	if call.CallerNumber != "" {
		setFields["caller_number"] = call.CallerNumber
	}
	if call.CallerName != "" {
		setFields["caller_name"] = call.CallerName
	}
	if call.BLegUUID != "" {
		setFields["b_leg_uuid"] = call.BLegUUID
	}
	if call.CalledNumber != "" {
		setFields["called_number"] = call.CalledNumber
	}
	if call.SIPCallID != "" {
		setFields["sip_call_id"] = call.SIPCallID
	}
	if call.ConferenceID != "" {
		setFields["conference_id"] = call.ConferenceID
	}
	// Enrichment fields: update whenever the incoming event carries a non-empty value
	if call.CallType != "" {
		setFields["call_type"] = call.CallType
	}
	if call.IsVIP {
		setFields["is_vip"] = true
	}
	if call.CallDialed {
		setFields["call_dialed"] = true
	}
	if !call.QueueUUID.IsZero() {
		setFields["queue_uuid"] = call.QueueUUID
	}
	if call.Domain != "" {
		setFields["domain"] = call.Domain
	}
	if call.ForwardType != "" {
		setFields["forward_type"] = call.ForwardType
	}
	if call.ForwardValue != "" {
		setFields["forward_value"] = call.ForwardValue
	}
	if call.ForwardName != "" {
		setFields["forward_name"] = call.ForwardName
	}
	if call.DidNumber != "" {
		setFields["did_number"] = call.DidNumber
	}
	if call.CampaignType != "" {
		setFields["campaign_type"] = call.CampaignType
	}
	if call.CampaignName != "" {
		setFields["campaign_name"] = call.CampaignName
	}
	if call.CampaignUUID != "" {
		setFields["campaign_uuid"] = call.CampaignUUID
	}
	if call.CampaignNumberUUID != "" {
		setFields["campaign_number_uuid"] = call.CampaignNumberUUID
	}
	if call.ContactUUID != "" {
		setFields["contact_uuid"] = call.ContactUUID
	}
	if call.ContactName != "" {
		setFields["contact_name"] = call.ContactName
	}
	if call.ConferenceMembers != nil {
		setFields["conference_members"] = call.ConferenceMembers
		setFields["conference_member_count"] = call.ConferenceMemberCount
	}
	if call.AgentExtension != "" {
		setFields["agent_extension"] = call.AgentExtension
	}
	if call.AgentName != "" {
		setFields["agent_name"] = call.AgentName
	}
	if call.AgentStatus != "" {
		setFields["agent_status"] = call.AgentStatus
	}
	if call.AIAgentStatus != "" {
		setFields["ai_agent_status"] = call.AIAgentStatus
	}
	if len(call.ContextPath) > 0 {
		setFields["context_path"] = call.ContextPath
	}
	if call.CurrentContext != "" {
		setFields["current_context"] = call.CurrentContext
	}
	if !call.CompanyUUID.IsZero() {
		setFields["company_uuid"] = call.CompanyUUID
	}
	applyCallPartyFields(setFields, call)
	if shouldUnsetForwardRouting(call) && call.AgentExtension == "" && call.AgentName == "" {
		setFields["agent_extension"] = ""
		setFields["agent_name"] = ""
		setFields["agent_status"] = ""
	}

	opts := options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": call.CallUUID},
		bson.M{"$setOnInsert": setOnInsert, "$set": setFields},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Error("Failed to upsert call from presence", zap.Error(err), zap.String("call_uuid", call.CallUUID))
		return nil, err
	}
	d.logger.Info("Upserted call from presence", zap.String("call_uuid", call.CallUUID), zap.String("status", status))
	return updated, nil
}

// EnrichCallWithQueueData is called on member-queue-start. It updates an existing
// presence-created record with queue metadata, or creates the record from scratch
// if the presence event was missed.
func (d *DS) EnrichCallWithQueueData(ctx context.Context, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	// Fallback fields used only when no presence record exists yet
	setOnInsert := bson.M{
		"caller_number": call.CallerNumber,
		"called_number": call.CalledNumber,
		"direction":     "inbound",
		"did_number":    call.DidNumber,
		"contact_uuid":  call.ContactUUID,
		"contact_name":  call.ContactName,
		"status":        "ringing",
		"started_at":    now,
		"ringing_at":    now,
		"created_at":    now,
	}

	// Queue-specific fields are always set
	setFields := bson.M{
		"queue_uuid":   call.QueueUUID,
		"company_uuid": call.CompanyUUID,
		"call_type":    "queue",
		"updated_at":   now,
	}
	applyCallPartyFields(setFields, call)

	opts := options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": call.CallUUID},
		bson.M{"$setOnInsert": setOnInsert, "$set": setFields, "$unset": bson.M{"forward_type": "", "forward_value": "", "forward_name": ""}},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Error("Failed to enrich call with queue data", zap.Error(err), zap.String("call_uuid", call.CallUUID))
		return nil, err
	}
	d.logger.Info("Enriched call with queue data", zap.String("call_uuid", call.CallUUID), zap.String("queue", call.QueueUUID.Hex()))
	return updated, nil
}

// EnrichCallOnBridge is called on call-bridge event for all calls (queue and non-queue).
// Sets status=bridged, bridged_at, domain, agent info when agent/extension answers.
func (d *DS) EnrichCallOnBridge(ctx context.Context, callUUID string, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	setFields := bson.M{
		"status":     "bridged", // Agent has answered - call is now bridged
		"bridged_at": now,
		"updated_at": now,
	}
	if call.CallerNumber != "" {
		setFields["caller_number"] = call.CallerNumber
	}
	if call.BLegUUID != "" {
		setFields["b_leg_uuid"] = call.BLegUUID
	}
	if call.CalledNumber != "" {
		setFields["called_number"] = call.CalledNumber
	}
	if call.SIPCallID != "" {
		setFields["sip_call_id"] = call.SIPCallID
	}
	if call.ConferenceID != "" {
		setFields["conference_id"] = call.ConferenceID
	}
	if call.Domain != "" {
		setFields["domain"] = call.Domain
	}
	if call.DidNumber != "" {
		setFields["did_number"] = call.DidNumber
	}
	if call.CampaignType != "" {
		setFields["campaign_type"] = call.CampaignType
	}
	if call.CampaignName != "" {
		setFields["campaign_name"] = call.CampaignName
	}
	if call.CampaignUUID != "" {
		setFields["campaign_uuid"] = call.CampaignUUID
	}
	if call.CampaignNumberUUID != "" {
		setFields["campaign_number_uuid"] = call.CampaignNumberUUID
	}
	if call.ForwardType != "" {
		setFields["forward_type"] = call.ForwardType
	}
	if call.ForwardValue != "" {
		setFields["forward_value"] = call.ForwardValue
	}
	if call.ForwardName != "" {
		setFields["forward_name"] = call.ForwardName
	}
	if call.AgentExtension != "" {
		setFields["agent_extension"] = call.AgentExtension
	}
	if call.AgentName != "" {
		setFields["agent_name"] = call.AgentName
	}
	if call.AgentStatus != "" {
		setFields["agent_status"] = call.AgentStatus
	}
	if call.AIAgentStatus != "" {
		setFields["ai_agent_status"] = call.AIAgentStatus
	}
	if call.CallType != "" {
		setFields["call_type"] = call.CallType
	}
	if len(call.ContextPath) > 0 {
		setFields["context_path"] = call.ContextPath
	}
	if call.CurrentContext != "" {
		setFields["current_context"] = call.CurrentContext
	}
	if !call.CompanyUUID.IsZero() {
		setFields["company_uuid"] = call.CompanyUUID
	}
	applyCallPartyFields(setFields, call)

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": callUUID},
		bson.M{"$set": setFields},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Warn("Failed to enrich call on bridge", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}
	d.logger.Info("Enriched call on bridge", zap.String("call_uuid", callUUID), zap.String("domain", call.Domain), zap.String("agent_status", call.AgentStatus))
	return updated, nil
}

// UpdateCallEnrichment updates enrichment fields (domain, contact, forward info) on a live_calls
// record without changing its status. Called on CHANNEL_CREATE B-leg enrichment (call-update).
func (d *DS) UpdateCallEnrichment(ctx context.Context, callUUID string, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()
	existing := &LiveCall{}
	findErr := collection.FindOne(ctx, bson.M{"call_uuid": callUUID}).Decode(existing)
	if findErr != nil && findErr != mongo.ErrNoDocuments {
		d.logger.Warn("Failed to load existing call before enrichment update", zap.Error(findErr), zap.String("call_uuid", callUUID))
		return nil, findErr
	}

	setFields := bson.M{"updated_at": now}
	if call.SIPCallID != "" {
		setFields["sip_call_id"] = call.SIPCallID
	}
	if call.Domain != "" {
		setFields["domain"] = call.Domain
	}
	if call.DidNumber != "" {
		setFields["did_number"] = call.DidNumber
	}
	if call.CampaignType != "" {
		setFields["campaign_type"] = call.CampaignType
	}
	if call.CampaignName != "" {
		setFields["campaign_name"] = call.CampaignName
	}
	if call.CampaignUUID != "" {
		setFields["campaign_uuid"] = call.CampaignUUID
	}
	if call.CampaignNumberUUID != "" {
		setFields["campaign_number_uuid"] = call.CampaignNumberUUID
	}
	if call.ForwardType != "" {
		setFields["forward_type"] = call.ForwardType
	}
	if call.ForwardValue != "" {
		setFields["forward_value"] = call.ForwardValue
	}
	if call.ForwardName != "" {
		setFields["forward_name"] = call.ForwardName
	}
	if call.ContactUUID != "" {
		setFields["contact_uuid"] = call.ContactUUID
	}
	if call.ContactName != "" {
		setFields["contact_name"] = call.ContactName
	}
	if call.CallType != "" {
		setFields["call_type"] = call.CallType
	}
	if call.Status != "" && !shouldPreserveExistingStatus(existing.Status, call.Status) {
		setFields["status"] = call.Status
	}
	if call.BLegUUID != "" {
		setFields["b_leg_uuid"] = call.BLegUUID
	}
	if call.CallerNumber != "" {
		setFields["caller_number"] = call.CallerNumber
	}
	if call.CalledNumber != "" {
		setFields["called_number"] = call.CalledNumber
	}
	if call.CallerName != "" {
		setFields["caller_name"] = call.CallerName
	}
	if call.AgentExtension != "" {
		setFields["agent_extension"] = call.AgentExtension
	}
	if call.AgentName != "" {
		setFields["agent_name"] = call.AgentName
	}
	if call.AgentStatus != "" {
		setFields["agent_status"] = call.AgentStatus
	}
	if call.AIAgentStatus != "" && !shouldPreserveExistingAIAgentStatus(existing.AIAgentStatus, call.AIAgentStatus) {
		setFields["ai_agent_status"] = call.AIAgentStatus
	}
	if len(call.ContextPath) > 0 {
		setFields["context_path"] = call.ContextPath
	}
	if call.CurrentContext != "" {
		setFields["current_context"] = call.CurrentContext
	}
	if call.ConferenceMembers != nil {
		setFields["conference_members"] = call.ConferenceMembers
		setFields["conference_member_count"] = call.ConferenceMemberCount
	}
	if !call.CompanyUUID.IsZero() {
		setFields["company_uuid"] = call.CompanyUUID
	}
	applyCallPartyFields(setFields, call)

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": callUUID},
		bson.M{"$set": setFields},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Warn("Failed to update call enrichment", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}
	d.logger.Info("Updated call enrichment", zap.String("call_uuid", callUUID), zap.String("domain", call.Domain))
	return updated, nil
}

// UpdateLiveCallAgentStatus updates agent-facing state for an existing live_calls record
// and may also advance the top-level call status for hold/unhold transitions.
func (d *DS) UpdateLiveCallAgentStatus(ctx context.Context, callUUID string, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	setFields := bson.M{
		"updated_at": now,
	}
	if call.AgentStatus != "" {
		setFields["agent_status"] = call.AgentStatus
	}
	if call.AIAgentStatus != "" {
		setFields["ai_agent_status"] = call.AIAgentStatus
	}
	if call.Status != "" {
		setFields["status"] = call.Status
	}
	if call.AgentExtension != "" {
		setFields["agent_extension"] = call.AgentExtension
	}
	if call.AgentName != "" {
		setFields["agent_name"] = call.AgentName
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": callUUID},
		bson.M{"$set": setFields},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Warn("Failed to update live call agent status", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}
	d.logger.Info("Updated live call agent status", zap.String("call_uuid", callUUID), zap.String("agent_status", call.AgentStatus), zap.String("status", call.Status))
	return updated, nil
}

func (d *DS) UpdateCallSentiment(ctx context.Context, callUUID string, sentiment string, sentimentScores map[string]float64) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	setFields := bson.M{
		"updated_at": now,
		"sentiment":  sentiment,
	}
	if len(sentimentScores) > 0 {
		setFields["sentiment_scores"] = sentimentScores
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": callUUID},
		bson.M{"$set": setFields},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Warn("Failed to update call sentiment", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}

	d.logger.Info("Updated call sentiment", zap.String("call_uuid", callUUID), zap.String("sentiment", sentiment))
	return updated, nil
}

func (d *DS) UpdateCallFinalAnalysis(ctx context.Context, callUUID string, sentiment string, sentimentScores map[string]float64, intent string, intentConfidence float64) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	setFields := bson.M{
		"updated_at": now,
	}
	if strings.TrimSpace(sentiment) != "" {
		setFields["sentiment"] = sentiment
	}
	if len(sentimentScores) > 0 {
		setFields["sentiment_scores"] = sentimentScores
	}
	if strings.TrimSpace(intent) != "" {
		setFields["intent"] = intent
		setFields["intent_confidence"] = intentConfidence
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": callUUID},
		bson.M{"$set": setFields},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Warn("Failed to update final call analysis", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}

	d.logger.Info("Updated final call analysis",
		zap.String("call_uuid", callUUID),
		zap.String("sentiment", sentiment),
		zap.String("intent", intent))
	return updated, nil
}

// UpsertCallRinging is called on call-ringing event (fired when B-leg is created and matches an
// A-leg). It applies enrichment fields and sets status=ringing with ringing_at. Uses upsert so
// it is safe even if call-start processing has not yet completed its MongoDB write.
func (d *DS) UpsertCallRinging(ctx context.Context, callUUID string, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	existing := &LiveCall{}
	findErr := collection.FindOne(ctx, bson.M{"call_uuid": callUUID}).Decode(existing)
	if findErr == nil {
		switch existing.Status {
		case "answered", "bridged", "on_hold", "hangup":
			setFields := bson.M{"updated_at": now}
			if call.SIPCallID != "" {
				setFields["sip_call_id"] = call.SIPCallID
			}
			if existing.BLegUUID == "" && call.BLegUUID != "" {
				setFields["b_leg_uuid"] = call.BLegUUID
			}
			if existing.CalledNumber == "" && call.CalledNumber != "" {
				setFields["called_number"] = call.CalledNumber
			}
			if existing.Domain == "" && call.Domain != "" {
				setFields["domain"] = call.Domain
			}
			if existing.DidNumber == "" && call.DidNumber != "" {
				setFields["did_number"] = call.DidNumber
			}
			if existing.ContactUUID == "" && call.ContactUUID != "" {
				setFields["contact_uuid"] = call.ContactUUID
			}
			if existing.ContactName == "" && call.ContactName != "" {
				setFields["contact_name"] = call.ContactName
			}
			if existing.CampaignType == "" && call.CampaignType != "" {
				setFields["campaign_type"] = call.CampaignType
			}
			if existing.CampaignName == "" && call.CampaignName != "" {
				setFields["campaign_name"] = call.CampaignName
			}
			if existing.CampaignUUID == "" && call.CampaignUUID != "" {
				setFields["campaign_uuid"] = call.CampaignUUID
			}
			if existing.CampaignNumberUUID == "" && call.CampaignNumberUUID != "" {
				setFields["campaign_number_uuid"] = call.CampaignNumberUUID
			}
			if call.ForwardName != "" && existing.ForwardName != call.ForwardName {
				setFields["forward_name"] = call.ForwardName
			}
			if len(call.ContextPath) > 0 {
				setFields["context_path"] = call.ContextPath
			}
			if call.CurrentContext != "" {
				setFields["current_context"] = call.CurrentContext
			}
			if !call.CompanyUUID.IsZero() && existing.CompanyUUID.IsZero() {
				setFields["company_uuid"] = call.CompanyUUID
			}
			if existing.QueueUUID.IsZero() && !call.QueueUUID.IsZero() {
				setFields["queue_uuid"] = call.QueueUUID
			}
			if !existing.IsVIP && call.IsVIP {
				setFields["is_vip"] = true
			}
			if call.AgentExtension != "" {
				setFields["agent_extension"] = call.AgentExtension
			}
			if call.AgentName != "" {
				setFields["agent_name"] = call.AgentName
			}
			if call.AgentStatus != "" {
				setFields["agent_status"] = call.AgentStatus
			}
			if call.AIAgentStatus != "" {
				setFields["ai_agent_status"] = call.AIAgentStatus
			}
			applyCallPartyFields(setFields, call)

			opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
			result := collection.FindOneAndUpdate(ctx, bson.M{"call_uuid": callUUID}, bson.M{"$set": setFields}, opts)
			updated := &LiveCall{}
			if err := result.Decode(updated); err != nil {
				d.logger.Error("Failed to preserve active call state on ringing upsert", zap.Error(err), zap.String("call_uuid", callUUID))
				return nil, err
			}
			d.logger.Info("Ignored ringing downgrade for active call", zap.String("call_uuid", callUUID), zap.String("existing_status", existing.Status))
			return updated, nil
		}
	} else if findErr != mongo.ErrNoDocuments {
		d.logger.Error("Failed to look up existing call before ringing upsert", zap.Error(findErr), zap.String("call_uuid", callUUID))
		return nil, findErr
	}

	// Immutable fields — only written if record does not exist yet
	setOnInsert := bson.M{
		"direction":  call.Direction,
		"started_at": now,
		"created_at": now,
	}
	if setOnInsert["direction"] == "" {
		setOnInsert["direction"] = "inbound"
	}

	// Always set on every ringing event
	setFields := bson.M{
		"status":     "ringing",
		"ringing_at": now,
		"updated_at": now,
	}
	if call.CallerNumber != "" {
		setFields["caller_number"] = call.CallerNumber
	}
	if call.BLegUUID != "" {
		setFields["b_leg_uuid"] = call.BLegUUID
	}
	if call.CalledNumber != "" {
		setFields["called_number"] = call.CalledNumber
	}
	if call.CallDialed {
		setFields["call_dialed"] = true
	}
	if call.IsVIP {
		setFields["is_vip"] = true
	}
	if !call.QueueUUID.IsZero() {
		setFields["queue_uuid"] = call.QueueUUID
	}
	if call.Domain != "" {
		setFields["domain"] = call.Domain
	}
	if call.DidNumber != "" {
		setFields["did_number"] = call.DidNumber
	}
	if call.CampaignType != "" {
		setFields["campaign_type"] = call.CampaignType
	}
	if call.CampaignName != "" {
		setFields["campaign_name"] = call.CampaignName
	}
	if call.CampaignUUID != "" {
		setFields["campaign_uuid"] = call.CampaignUUID
	}
	if call.CampaignNumberUUID != "" {
		setFields["campaign_number_uuid"] = call.CampaignNumberUUID
	}
	if call.ForwardType != "" {
		setFields["forward_type"] = call.ForwardType
	}
	if call.ForwardValue != "" {
		setFields["forward_value"] = call.ForwardValue
	}
	if call.ForwardName != "" {
		setFields["forward_name"] = call.ForwardName
	}
	if call.CallType != "" {
		setFields["call_type"] = call.CallType
	} else if call.ForwardType != "" {
		setFields["call_type"] = strings.ToLower(call.ForwardType)
	}
	if call.ContactUUID != "" {
		setFields["contact_uuid"] = call.ContactUUID
	}
	if call.ContactName != "" {
		setFields["contact_name"] = call.ContactName
	}
	if call.AgentExtension != "" {
		setFields["agent_extension"] = call.AgentExtension
	}
	if call.AgentName != "" {
		setFields["agent_name"] = call.AgentName
	}
	if call.AgentStatus != "" {
		setFields["agent_status"] = call.AgentStatus
	}
	if call.AIAgentStatus != "" {
		setFields["ai_agent_status"] = call.AIAgentStatus
	}
	if len(call.ContextPath) > 0 {
		setFields["context_path"] = call.ContextPath
	}
	if call.CurrentContext != "" {
		setFields["current_context"] = call.CurrentContext
	}
	if !call.CompanyUUID.IsZero() {
		setFields["company_uuid"] = call.CompanyUUID
	}
	applyCallPartyFields(setFields, call)
	if shouldUnsetForwardRouting(call) && call.AgentExtension == "" && call.AgentName == "" {
		setFields["agent_extension"] = ""
		setFields["agent_name"] = ""
		setFields["agent_status"] = ""
	}

	updateDoc := bson.M{
		"$setOnInsert": setOnInsert,
		"$set":         setFields,
	}
	if shouldUnsetForwardRouting(call) {
		updateDoc["$unset"] = bson.M{
			"forward_type":  "",
			"forward_value": "",
			"forward_name":  "",
		}
	}

	opts := options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": callUUID},
		updateDoc,
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Error("Failed to upsert call ringing", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}
	d.logger.Info("Upserted call ringing", zap.String("call_uuid", callUUID), zap.String("domain", call.Domain), zap.String("agent_extension", call.AgentExtension), zap.String("agent_name", call.AgentName), zap.String("agent_status", call.AgentStatus))
	return updated, nil
}

// UpsertCallWaiting records that a queue call is answered by the queue and waiting for an agent.
// It preserves queue routing metadata so live_calls can show where the caller is waiting.
func (d *DS) UpsertCallWaiting(ctx context.Context, callUUID string, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	existing := &LiveCall{}
	findErr := collection.FindOne(ctx, bson.M{"call_uuid": callUUID}).Decode(existing)
	if findErr == nil {
		switch existing.Status {
		case "answered", "bridged", "on_hold", "hangup":
			setFields := bson.M{"updated_at": now}
			if call.SIPCallID != "" {
				setFields["sip_call_id"] = call.SIPCallID
			}
			if existing.BLegUUID == "" && call.BLegUUID != "" {
				setFields["b_leg_uuid"] = call.BLegUUID
			}
			if existing.CalledNumber == "" && call.CalledNumber != "" {
				setFields["called_number"] = call.CalledNumber
			}
			if existing.Domain == "" && call.Domain != "" {
				setFields["domain"] = call.Domain
			}
			if existing.DidNumber == "" && call.DidNumber != "" {
				setFields["did_number"] = call.DidNumber
			}
			if existing.ContactUUID == "" && call.ContactUUID != "" {
				setFields["contact_uuid"] = call.ContactUUID
			}
			if existing.ContactName == "" && call.ContactName != "" {
				setFields["contact_name"] = call.ContactName
			}
			if existing.CampaignType == "" && call.CampaignType != "" {
				setFields["campaign_type"] = call.CampaignType
			}
			if existing.CampaignName == "" && call.CampaignName != "" {
				setFields["campaign_name"] = call.CampaignName
			}
			if existing.CampaignUUID == "" && call.CampaignUUID != "" {
				setFields["campaign_uuid"] = call.CampaignUUID
			}
			if existing.CampaignNumberUUID == "" && call.CampaignNumberUUID != "" {
				setFields["campaign_number_uuid"] = call.CampaignNumberUUID
			}
			if existing.ForwardType == "" && call.ForwardType != "" {
				setFields["forward_type"] = call.ForwardType
			}
			if existing.ForwardValue == "" && call.ForwardValue != "" {
				setFields["forward_value"] = call.ForwardValue
			}
			if existing.ForwardName == "" && call.ForwardName != "" {
				setFields["forward_name"] = call.ForwardName
			}
			if len(existing.ContextPath) == 0 && len(call.ContextPath) > 0 {
				setFields["context_path"] = call.ContextPath
			}
			if existing.CurrentContext == "" && call.CurrentContext != "" {
				setFields["current_context"] = call.CurrentContext
			}
			if !call.CompanyUUID.IsZero() && existing.CompanyUUID.IsZero() {
				setFields["company_uuid"] = call.CompanyUUID
			}
			if existing.QueueUUID.IsZero() && !call.QueueUUID.IsZero() {
				setFields["queue_uuid"] = call.QueueUUID
			}
			applyCallPartyFields(setFields, call)

			opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
			result := collection.FindOneAndUpdate(ctx, bson.M{"call_uuid": callUUID}, bson.M{"$set": setFields}, opts)
			updated := &LiveCall{}
			if err := result.Decode(updated); err != nil {
				d.logger.Error("Failed to preserve active call state on waiting upsert", zap.Error(err), zap.String("call_uuid", callUUID))
				return nil, err
			}
			return updated, nil
		}
	} else if findErr != mongo.ErrNoDocuments {
		d.logger.Error("Failed to look up existing call before waiting upsert", zap.Error(findErr), zap.String("call_uuid", callUUID))
		return nil, findErr
	}

	setOnInsert := bson.M{
		"direction":  call.Direction,
		"started_at": now,
		"created_at": now,
	}
	if setOnInsert["direction"] == "" {
		setOnInsert["direction"] = "inbound"
	}

	setFields := bson.M{
		"status":          "waiting",
		"answered_at":     now,
		"updated_at":      now,
		"agent_extension": "",
		"agent_name":      "",
		"agent_status":    "",
	}
	if call.CallerNumber != "" {
		setFields["caller_number"] = call.CallerNumber
	}
	if call.BLegUUID != "" {
		setFields["b_leg_uuid"] = call.BLegUUID
	}
	if call.SIPCallID != "" {
		setFields["sip_call_id"] = call.SIPCallID
	}
	if call.CalledNumber != "" {
		setFields["called_number"] = call.CalledNumber
	}
	if !call.QueueUUID.IsZero() {
		setFields["queue_uuid"] = call.QueueUUID
	}
	if call.Domain != "" {
		setFields["domain"] = call.Domain
	}
	if call.DidNumber != "" {
		setFields["did_number"] = call.DidNumber
	}
	if call.CampaignType != "" {
		setFields["campaign_type"] = call.CampaignType
	}
	if call.CampaignName != "" {
		setFields["campaign_name"] = call.CampaignName
	}
	if call.CampaignUUID != "" {
		setFields["campaign_uuid"] = call.CampaignUUID
	}
	if call.CampaignNumberUUID != "" {
		setFields["campaign_number_uuid"] = call.CampaignNumberUUID
	}
	if call.ForwardType != "" {
		setFields["forward_type"] = call.ForwardType
	}
	if call.ForwardValue != "" {
		setFields["forward_value"] = call.ForwardValue
	}
	if call.ForwardName != "" {
		setFields["forward_name"] = call.ForwardName
	}
	if call.CallType != "" {
		setFields["call_type"] = call.CallType
	}
	if call.ContactUUID != "" {
		setFields["contact_uuid"] = call.ContactUUID
	}
	if call.ContactName != "" {
		setFields["contact_name"] = call.ContactName
	}
	if len(call.ContextPath) > 0 {
		setFields["context_path"] = call.ContextPath
	}
	if call.CurrentContext != "" {
		setFields["current_context"] = call.CurrentContext
	}
	if !call.CompanyUUID.IsZero() {
		setFields["company_uuid"] = call.CompanyUUID
	}
	applyCallPartyFields(setFields, call)

	opts := options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": callUUID},
		bson.M{"$setOnInsert": setOnInsert, "$set": setFields},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Error("Failed to upsert call waiting", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}
	return updated, nil
}

// UpdateCallToRinging sets the call status to "ringing" and records ringing_at timestamp.
// Called when CHANNEL_STATE ringing event is received.
func (d *DS) UpdateCallToRinging(ctx context.Context, callUUID string) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()
	setFields := bson.M{
		"status":     "ringing",
		"ringing_at": now,
		"updated_at": now,
	}
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"call_uuid": callUUID}, bson.M{"$set": setFields}, opts)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Warn("Failed to update call to ringing", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}
	d.logger.Info("Updated call to ringing", zap.String("call_uuid", callUUID))
	return updated, nil
}

func (d *DS) GetCall(ctx context.Context, callUUID string) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	call := &LiveCall{}
	err := collection.FindOne(ctx, bson.M{"call_uuid": callUUID}).Decode(call)
	if err != nil {
		d.logger.Debug("Call not found", zap.String("call_uuid", callUUID))
		return nil, err
	}
	return call, nil
}

func (d *DS) GetCallByBLegUUID(ctx context.Context, bLegUUID string) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	call := &LiveCall{}
	normalizedBLegUUID := strings.TrimSpace(bLegUUID)
	err := collection.FindOne(ctx, bson.M{"b_leg_uuid": normalizedBLegUUID}).Decode(call)
	if err != nil {
		d.logger.Debug("Call not found by b_leg_uuid", zap.String("b_leg_uuid", normalizedBLegUUID))
		return nil, err
	}
	return call, nil
}

func normalizeAttemptedAgentExtension(value string) string {
	normalized := strings.TrimSpace(value)
	if normalized == "" {
		return ""
	}
	if at := strings.Index(normalized, "@"); at >= 0 {
		normalized = normalized[:at]
	}
	normalized = strings.TrimSuffix(normalized, "_web")
	normalized = strings.TrimSuffix(normalized, "_hw")
	return strings.TrimSpace(normalized)
}

func (d *DS) AppendAttemptedAgent(ctx context.Context, callUUID string, agent AttemptedAgent) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	normalizedExtension := normalizeAttemptedAgentExtension(agent.Extension)
	if callUUID == "" || normalizedExtension == "" {
		return d.GetCall(ctx, callUUID)
	}

	existing, err := d.GetCall(ctx, callUUID)
	if err != nil {
		return nil, err
	}

	for _, attempted := range existing.AttemptedAgent {
		if normalizeAttemptedAgentExtension(attempted.Extension) == normalizedExtension {
			return existing, nil
		}
	}

	agent.Extension = normalizedExtension
	now := time.Now()
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"call_uuid": callUUID},
		bson.M{
			"$push": bson.M{"attempted_agent": agent},
			"$set":  bson.M{"updated_at": now},
		},
		opts,
	)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Warn("Failed to append attempted agent", zap.Error(err), zap.String("call_uuid", callUUID), zap.String("agent_extension", normalizedExtension))
		return nil, err
	}

	d.logger.Info("Appended attempted agent",
		zap.String("call_uuid", callUUID),
		zap.String("agent_name", agent.Name),
		zap.String("agent_extension", normalizedExtension),
	)

	return updated, nil
}

type LiveCallWrapUpUpdate struct {
	CallUUID        string
	ChannelUUID     string
	SIPCallID       string
	CallerNumber    string
	DidNumber       string
	AgentName       string
	AgentExtension  string
	WrapUpStartTime int64
	WrapUpEndTime   int64
}

func (d *DS) UpdateLiveCallWrapUp(ctx context.Context, update LiveCallWrapUpUpdate) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")

	orFilters := bson.A{}
	if normalized := strings.TrimSpace(update.CallUUID); normalized != "" {
		orFilters = append(orFilters, bson.M{"call_uuid": normalized}, bson.M{"b_leg_uuid": normalized})
	}
	if normalized := strings.TrimSpace(update.ChannelUUID); normalized != "" {
		orFilters = append(orFilters, bson.M{"channel_uuid": normalized})
	}
	if normalized := strings.TrimSpace(update.SIPCallID); normalized != "" {
		orFilters = append(orFilters, bson.M{"sip_call_id": normalized})
	}
	if len(orFilters) == 0 {
		return nil, mongo.ErrNoDocuments
	}

	setFields := bson.M{"updated_at": time.Now()}
	if update.WrapUpStartTime > 0 {
		setFields["wrap_up_start_time"] = update.WrapUpStartTime
	}
	if update.WrapUpEndTime > 0 {
		setFields["wrap_up_end_time"] = update.WrapUpEndTime
	}
	if strings.TrimSpace(update.CallerNumber) != "" {
		setFields["caller_number"] = strings.TrimSpace(update.CallerNumber)
	}
	if strings.TrimSpace(update.DidNumber) != "" {
		setFields["did_number"] = strings.TrimSpace(update.DidNumber)
	}
	if strings.TrimSpace(update.AgentName) != "" {
		setFields["agent_name"] = strings.TrimSpace(update.AgentName)
	}
	if strings.TrimSpace(update.AgentExtension) != "" {
		setFields["agent_extension"] = strings.TrimSpace(update.AgentExtension)
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"$or": orFilters}, bson.M{"$set": setFields}, opts)

	updated := &LiveCall{}
	if err := result.Decode(updated); err != nil {
		d.logger.Warn("Failed to update live call wrap-up metadata",
			zap.Error(err),
			zap.String("call_uuid", update.CallUUID),
			zap.String("channel_uuid", update.ChannelUUID),
			zap.String("sip_call_id", update.SIPCallID),
		)
		return nil, err
	}

	d.logger.Info("Updated live call wrap-up metadata",
		zap.String("call_uuid", updated.CallUUID),
		zap.Int64("wrap_up_start_time", update.WrapUpStartTime),
		zap.Int64("wrap_up_end_time", update.WrapUpEndTime),
	)

	return updated, nil
}

func (d *DS) UpdateCallStatus(ctx context.Context, callUUID string, status string) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	updates := bson.M{
		"status":     status,
		"updated_at": time.Now(),
	}

	// Update relevant timestamp fields based on status
	switch status {
	case "ringing":
		updates["ringing_at"] = time.Now()
	case "answered":
		updates["answered_at"] = time.Now()
	case "completed", "abandoned":
		updates["ended_at"] = time.Now()
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"call_uuid": callUUID}, bson.M{"$set": updates}, opts)

	call := &LiveCall{}
	err := result.Decode(call)
	if err != nil {
		d.logger.Error("Failed to update call status", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}

	d.logger.Info("Updated call status", zap.String("call_uuid", callUUID), zap.String("status", status))
	return call, nil
}

func (d *DS) UpdateCallWithAgent(ctx context.Context, callUUID string, agentID string, agentName string, channelUUID string, sIPCallID string) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	updates := bson.M{
		"agent_id":     agentID,
		"agent_name":   agentName,
		"channel_uuid": channelUUID,
		"sip_call_id":  sIPCallID,
		"status":       "answered",
		"answered_at":  time.Now(),
		"updated_at":   time.Now(),
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"call_uuid": callUUID}, bson.M{"$set": updates}, opts)

	call := &LiveCall{}
	err := result.Decode(call)
	if err != nil {
		d.logger.Error("Failed to update call with agent", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}

	d.logger.Info("Updated call with agent", zap.String("call_uuid", callUUID), zap.String("agent", agentName))
	return call, nil
}

func (d *DS) MarkCallHangup(ctx context.Context, callUUID string, hangupCause string, cause string) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()
	normalizedHangupCause := strings.TrimSpace(hangupCause)
	normalizedCause := strings.TrimSpace(cause)
	if normalizedHangupCause == "" {
		normalizedHangupCause = normalizedCause
	}

	// Get the current call to calculate durations
	call, err := d.GetCall(ctx, callUUID)
	if err != nil && !errors.Is(err, mongo.ErrNoDocuments) {
		d.logger.Warn("Could not fetch call for calculating durations", zap.String("call_uuid", callUUID), zap.Error(err))
	}

	updates := bson.M{
		"status":     "hangup",
		"ended_at":   now,
		"updated_at": now,
	}

	// Queue timeout events can arrive with cause but no FreeSWITCH hangup_cause.
	if normalizedHangupCause != "" {
		updates["hangup_cause"] = normalizedHangupCause
	}
	if normalizedCause != "" {
		updates["cause"] = normalizedCause
	}

	// Calculate wait and talk times if we have the data
	if call != nil {
		// For outbound calls that never reached answer/bridge, convert the in-flight
		// ringing agent state into an explicit terminal outcome.
		if call.AnsweredAt == nil && call.BridgedAt == nil {
			switch normalizedHangupCause {
			case "NO_ANSWER":
				updates["agent_status"] = "No Answer"
			case "USER_BUSY":
				updates["agent_status"] = "Busy"
			case "ORIGINATOR_CANCEL":
				updates["agent_status"] = "Cancelled"
			}
		}

		isQueueCall := strings.EqualFold(call.CallType, "queue")
		if !isQueueCall {
			for _, context := range call.ContextPath {
				if strings.EqualFold(context, "queue") {
					isQueueCall = true
					break
				}
			}
		}

		if isQueueCall && call.BridgedAt == nil {
			updates["agent_name"] = ""
			updates["agent_extension"] = ""
			updates["agent_status"] = ""
		}

		// Queue calls are answered into the queue first, so everything before the
		// agent bridge counts as waiting. Talk time starts only after a real bridge.
		if isQueueCall {
			waitEnd := now
			if call.BridgedAt != nil {
				waitEnd = *call.BridgedAt
			}
			call.WaitTimeSec = int(waitEnd.Sub(call.StartedAt).Seconds())
		} else if call.AnsweredAt != nil {
			call.WaitTimeSec = int(call.AnsweredAt.Sub(call.StartedAt).Seconds())
		}

		// Talk time only starts after the customer is bridged to an agent for
		// queue calls. Non-queue calls can still fall back to answered_at.
		if isQueueCall {
			call.TalkTimeSec = 0
			if call.BridgedAt != nil {
				call.TalkTimeSec = int(now.Sub(*call.BridgedAt).Seconds())
			}
		} else {
			talkStartTime := call.AnsweredAt
			if call.BridgedAt != nil {
				talkStartTime = call.BridgedAt
			}
			if talkStartTime != nil {
				call.TalkTimeSec = int(now.Sub(*talkStartTime).Seconds())
			}
		}

		updates["wait_time_sec"] = call.WaitTimeSec
		updates["talk_time_sec"] = call.TalkTimeSec
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"call_uuid": callUUID}, bson.M{"$set": updates}, opts)

	updatedCall := &LiveCall{}
	err = result.Decode(updatedCall)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			d.logger.Info("No live call found to mark hangup", zap.String("call_uuid", callUUID))
			return nil, nil
		}
		d.logger.Error("Failed to mark call hangup", zap.Error(err), zap.String("call_uuid", callUUID))
		return nil, err
	}

	d.logger.Info("Marked call hangup", zap.String("call_uuid", callUUID), zap.String("hangup_cause", normalizedHangupCause), zap.String("cause", normalizedCause), zap.Int("wait_time", updatedCall.WaitTimeSec), zap.Int("talk_time", updatedCall.TalkTimeSec))
	return updatedCall, nil
}

// MarkConferenceCallsHangupByUUID closes conference-derived live_calls rows that
// match the provided UUID directly or as a component of a composite conference id.
// Conference live rows are not always stamped with an explicit conference context,
// so this matcher also covers conference_id and conference member identifiers.
func (d *DS) MarkConferenceCallsHangupByUUID(ctx context.Context, callUUID string, hangupCause string, cause string) (int64, error) {
	normalizedUUID := strings.TrimSpace(callUUID)
	if normalizedUUID == "" {
		return 0, nil
	}

	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()
	componentPattern := "(^|_)" + regexp.QuoteMeta(normalizedUUID) + "($|_)"

	filter := bson.M{
		"status": bson.M{"$ne": "hangup"},
		"$or": []bson.M{
			{"call_uuid": normalizedUUID},
			{"b_leg_uuid": normalizedUUID},
			{"bridge_uuid": normalizedUUID},
			{"channel_uuid": normalizedUUID},
			{"conference_id": normalizedUUID},
			{"call_uuid": bson.M{"$regex": componentPattern}},
			{"conference_id": bson.M{"$regex": componentPattern}},
			{"conference_members.unique_id": normalizedUUID},
			{"conference_members.number": normalizedUUID},
		},
	}

	updates := bson.M{
		"status":     "hangup",
		"ended_at":   now,
		"updated_at": now,
	}
	if hangupCause != "" {
		updates["hangup_cause"] = hangupCause
	}
	if cause != "" {
		updates["cause"] = cause
	}

	result, err := collection.UpdateMany(ctx, filter, bson.M{"$set": updates})
	if err != nil {
		d.logger.Warn("Failed to mark conference calls as hangup by UUID", zap.Error(err), zap.String("call_uuid", normalizedUUID))
		return 0, err
	}

	if result.ModifiedCount > 0 {
		d.logger.Info("Marked conference calls as hangup by UUID", zap.String("call_uuid", normalizedUUID), zap.Int64("modified_count", result.ModifiedCount))
	}

	return result.ModifiedCount, nil
}

// MarkNonConferenceCallHangupByMemberUUID closes active standalone rows for a member
// that has been merged into a conference. Conference-context rows are explicitly excluded.
func (d *DS) MarkNonConferenceCallHangupByMemberUUID(
	ctx context.Context,
	memberUUID string,
	domain string,
	hangupCause string,
	cause string,
) (int64, error) {
	normalizedUUID := strings.TrimSpace(memberUUID)
	if normalizedUUID == "" {
		return 0, nil
	}

	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	filter := bson.M{
		"status": bson.M{"$ne": "hangup"},
		"$and": []bson.M{
			{
				"$nor": []bson.M{
					{"call_type": bson.M{"$regex": "^conference$", "$options": "i"}},
					{"current_context": bson.M{"$regex": "^conference$", "$options": "i"}},
					{"context_path": "conference"},
				},
			},
			{
				"$or": []bson.M{
					{"call_uuid": normalizedUUID},
					{"b_leg_uuid": normalizedUUID},
					{"channel_uuid": normalizedUUID},
				},
			},
		},
	}

	trimmedDomain := strings.TrimSpace(domain)
	if trimmedDomain != "" {
		filter["domain"] = trimmedDomain
	}

	updates := bson.M{
		"status":       "hangup",
		"ended_at":     now,
		"updated_at":   now,
		"hangup_cause": "CONFERENCE_MERGE",
		"cause":        "CONFERENCE_MERGE",
	}
	if strings.TrimSpace(hangupCause) != "" {
		updates["hangup_cause"] = strings.TrimSpace(hangupCause)
	}
	if strings.TrimSpace(cause) != "" {
		updates["cause"] = strings.TrimSpace(cause)
	}

	result, err := collection.UpdateMany(ctx, filter, bson.M{"$set": updates})
	if err != nil {
		d.logger.Warn(
			"Failed to mark merged member non-conference calls as hangup",
			zap.Error(err),
			zap.String("member_uuid", normalizedUUID),
			zap.String("domain", trimmedDomain),
		)
		return 0, err
	}

	return result.ModifiedCount, nil
}

// MarkCallAnswered marks a call as answered and enriches it with call details.
// Sets status=answered, answered_at, and enriches with caller/domain/contact/forward/context info.
// Uses upsert to create record if it doesn't exist.
func (d *DS) MarkCallAnswered(ctx context.Context, callUUID string, call *LiveCall) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	now := time.Now()

	setFields := bson.M{
		"status":      "answered",
		"answered_at": now,
		"updated_at":  now,
		"call_uuid":   callUUID,
	}
	setOnInsert := bson.M{
		"started_at": now,
		"created_at": now,
	}

	if call.CallerNumber != "" {
		setFields["caller_number"] = call.CallerNumber
	}
	if call.BLegUUID != "" {
		setFields["b_leg_uuid"] = call.BLegUUID
	}
	if call.SIPCallID != "" {
		setFields["sip_call_id"] = call.SIPCallID
	}
	if call.ConferenceID != "" {
		setFields["conference_id"] = call.ConferenceID
	}
	if call.CalledNumber != "" {
		setFields["called_number"] = call.CalledNumber
	}
	if call.Domain != "" {
		setFields["domain"] = call.Domain
	}
	if call.ForwardType != "" {
		setFields["forward_type"] = call.ForwardType
	}
	if call.ForwardValue != "" {
		setFields["forward_value"] = call.ForwardValue
	}
	if call.ForwardName != "" {
		setFields["forward_name"] = call.ForwardName
	}
	if call.CallType != "" {
		setFields["call_type"] = call.CallType
	}
	if call.DidNumber != "" {
		setFields["did_number"] = call.DidNumber
	}
	if call.CampaignType != "" {
		setFields["campaign_type"] = call.CampaignType
	}
	if call.CampaignName != "" {
		setFields["campaign_name"] = call.CampaignName
	}
	if call.CampaignUUID != "" {
		setFields["campaign_uuid"] = call.CampaignUUID
	}
	if call.CampaignNumberUUID != "" {
		setFields["campaign_number_uuid"] = call.CampaignNumberUUID
	}
	if call.ContactUUID != "" {
		setFields["contact_uuid"] = call.ContactUUID
	}
	if call.ContactName != "" {
		setFields["contact_name"] = call.ContactName
	}
	if call.ConferenceMembers != nil {
		setFields["conference_members"] = call.ConferenceMembers
		setFields["conference_member_count"] = call.ConferenceMemberCount
	}
	if call.AgentExtension != "" {
		setFields["agent_extension"] = call.AgentExtension
	}
	if call.AgentName != "" {
		setFields["agent_name"] = call.AgentName
	}
	if call.AgentStatus != "" {
		setFields["agent_status"] = call.AgentStatus
	}
	if call.AIAgentStatus != "" {
		setFields["ai_agent_status"] = call.AIAgentStatus
	}
	if len(call.ContextPath) > 0 {
		setFields["context_path"] = call.ContextPath
	}
	if call.CurrentContext != "" {
		setFields["current_context"] = call.CurrentContext
	}
	if !call.CompanyUUID.IsZero() {
		setFields["company_uuid"] = call.CompanyUUID
	}
	applyCallPartyFields(setFields, call)
	if shouldUnsetForwardRouting(call) && call.AgentExtension == "" && call.AgentName == "" {
		setFields["agent_extension"] = ""
		setFields["agent_name"] = ""
		setFields["agent_status"] = ""
	}

	updateDoc := bson.M{"$set": setFields, "$setOnInsert": setOnInsert}
	if shouldUnsetForwardRouting(call) {
		updateDoc["$unset"] = bson.M{
			"forward_type":  "",
			"forward_value": "",
			"forward_name":  "",
		}
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After).SetUpsert(true)
	result := collection.FindOneAndUpdate(ctx, bson.M{"call_uuid": callUUID}, updateDoc, opts)

	updatedCall := &LiveCall{}
	err := result.Decode(updatedCall)
	if err != nil {
		d.logger.Warn("Failed to decode call after marking answered", zap.Error(err), zap.String("call_uuid", callUUID))
		// Return partial success - upsert may have succeeded even if decode failed
		return nil, nil
	}

	d.logger.Info("Marked call answered", zap.String("call_uuid", callUUID), zap.String("caller_number", call.CallerNumber), zap.String("call_type", call.CallType))
	return updatedCall, nil
}

// UpdateCallBridgeStatus updates a call's status and sets appropriate timestamps
// For status=answered: sets answered_at (call is answered by queue/IVR, MOH playing)
// For status=bridged: sets bridged_at (call is connected to agent)
// For status=ringing: no timestamp set (agent is ringing)
// Also sets agent information including extension and context
// Uses upsert to create record if it doesn't exist yet; keeps empty strings for missing data
func (d *DS) UpdateCallBridgeStatus(ctx context.Context, callUUID string, status string, answeredAt time.Time, sipCallID string, agentName string, agentExtension string, agentStatus string, contextPath []string, currentContext string, channelUUID string, bLegUUID string) error {
	collection := d.client.Database(d.database).Collection("live_calls")

	setFields := bson.M{
		"status":     status,
		"updated_at": time.Now(),
		"call_uuid":  callUUID,
	}

	// Set appropriate timestamp based on status
	if status == "answered" {
		setFields["answered_at"] = answeredAt
	} else if status == "bridged" {
		setFields["bridged_at"] = answeredAt
	}
	// For "ringing" status, no timestamp is set

	if sipCallID != "" {
		setFields["sip_call_id"] = sipCallID
	}

	// Add agent information - keep empty string if not provided
	if agentName != "" {
		setFields["agent_name"] = agentName
	} else {
		setFields["agent_name"] = ""
	}

	// Agent extension
	if agentExtension != "" {
		setFields["agent_extension"] = agentExtension
	} else {
		setFields["agent_extension"] = ""
	}

	// Agent status (Ringing/Answered)
	if agentStatus != "" {
		setFields["agent_status"] = agentStatus
	} else {
		setFields["agent_status"] = ""
	}

	// Context path - store as array
	if len(contextPath) > 0 {
		setFields["context_path"] = contextPath
	} else {
		setFields["context_path"] = bson.A{}
	}

	// Current context
	if currentContext != "" {
		setFields["current_context"] = currentContext
	} else {
		setFields["current_context"] = ""
	}

	// Channel UUID
	if channelUUID != "" {
		setFields["channel_uuid"] = channelUUID
	}
	if bLegUUID != "" {
		setFields["b_leg_uuid"] = bLegUUID
	}

	opts := options.FindOneAndUpdate().SetUpsert(true)
	result := collection.FindOneAndUpdate(ctx, bson.M{"call_uuid": callUUID}, bson.M{"$set": setFields}, opts)

	if result.Err() != nil && result.Err().Error() != "mongo: no documents in result" {
		d.logger.Warn("Failed to update call bridge status", zap.Error(result.Err()), zap.String("call_uuid", callUUID))
		// Non-blocking - don't return error
	}

	d.logger.Info("Updated call bridge status", zap.String("call_uuid", callUUID), zap.String("status", status), zap.String("agent", agentName), zap.String("extension", agentExtension))
	return nil
}

func (d *DS) GetActiveCalls(ctx context.Context, queueUUID string) ([]LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	opts := options.Find().SetSort(bson.M{"started_at": -1})

	filter := bson.M{
		"status": bson.M{
			"$in": []string{"ringing", "answered", "bridged"},
		},
		"$or": []bson.M{
			{"ended_at": bson.M{"$exists": false}},
			{"ended_at": nil},
		},
	}

	if queueUUID != "" {
		qID, _ := primitive.ObjectIDFromHex(queueUUID)
		filter["queue_uuid"] = qID
	}

	cursor, err := collection.Find(ctx, filter, opts)
	if err != nil {
		d.logger.Error("Failed to query active calls", zap.Error(err))
		return nil, err
	}
	defer cursor.Close(ctx)

	var calls []LiveCall
	if err = cursor.All(ctx, &calls); err != nil {
		d.logger.Error("Failed to decode active calls", zap.Error(err))
		return nil, err
	}
	return calls, nil
}

func (d *DS) GetOpenCallsMissingHangupCause(ctx context.Context, updatedBefore time.Time, limit int) ([]LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")

	filter := bson.M{
		"hangup_cause": bson.M{"$exists": false},
		"status":       bson.M{"$ne": "hangup"},
		"updated_at":   bson.M{"$lt": updatedBefore},
	}

	opts := options.Find().SetSort(bson.M{"updated_at": 1})
	if limit > 0 {
		opts.SetLimit(int64(limit))
	}

	cursor, err := collection.Find(ctx, filter, opts)
	if err != nil {
		d.logger.Error("Failed to query live calls missing hangup cause", zap.Error(err))
		return nil, err
	}
	defer cursor.Close(ctx)

	var calls []LiveCall
	if err = cursor.All(ctx, &calls); err != nil {
		d.logger.Error("Failed to decode live calls missing hangup cause", zap.Error(err))
		return nil, err
	}
	return calls, nil
}

func (d *DS) HasActiveCallForAgent(ctx context.Context, agentName string, agentExtension string) (bool, error) {
	collection := d.client.Database(d.database).Collection("live_calls")

	agentName = strings.TrimSpace(agentName)
	agentExtension = strings.TrimSpace(agentExtension)
	if agentName == "" && agentExtension == "" {
		return false, nil
	}

	agentFilters := []bson.M{}
	if agentName != "" {
		agentFilters = append(agentFilters, bson.M{"agent_name": agentName})
	}
	if agentExtension != "" {
		agentFilters = append(agentFilters, bson.M{"agent_extension": agentExtension})
	}

	filter := bson.M{
		"status": bson.M{
			"$in": []string{"ringing", "answered", "bridged", "on_hold"},
		},
		"$or": agentFilters,
		"$and": []bson.M{
			{
				"$or": []bson.M{
					{"ended_at": bson.M{"$exists": false}},
					{"ended_at": nil},
				},
			},
		},
	}

	count, err := collection.CountDocuments(ctx, filter)
	if err != nil {
		d.logger.Error("Failed to count active calls for agent", zap.Error(err), zap.String("agent_name", agentName), zap.String("agent_extension", agentExtension))
		return false, err
	}

	return count > 0, nil
}

func (d *DS) GetPriorityWaitingQueueCall(ctx context.Context, queueUUID string) (*LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")

	qID, err := primitive.ObjectIDFromHex(queueUUID)
	if err != nil {
		return nil, err
	}

	filter := bson.M{
		"queue_uuid": qID,
		"call_type":  "queue",
		"status": bson.M{
			"$in": []string{"created", "ringing", "answered"},
		},
		"$or": []bson.M{
			{"bridged_at": bson.M{"$exists": false}},
			{"bridged_at": nil},
		},
	}

	opts := options.FindOne().
		SetSort(bson.D{
			{Key: "is_vip", Value: -1},
			{Key: "started_at", Value: 1},
			{Key: "created_at", Value: 1},
		})

	call := &LiveCall{}
	if err := collection.FindOne(ctx, filter, opts).Decode(call); err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		d.logger.Error("Failed to query priority waiting queue call", zap.Error(err), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	return call, nil
}

func (d *DS) GetCallHistory(ctx context.Context, queueUUID string, limit int64) ([]LiveCall, error) {
	collection := d.client.Database(d.database).Collection("live_calls")
	opts := options.Find().SetSort(bson.M{"ended_at": -1}).SetLimit(limit)

	filter := bson.M{
		"status": bson.M{
			"$in": []string{"completed", "abandoned"},
		},
	}

	if queueUUID != "" {
		qID, _ := primitive.ObjectIDFromHex(queueUUID)
		filter["queue_uuid"] = qID
	}

	cursor, err := collection.Find(ctx, filter, opts)
	if err != nil {
		d.logger.Error("Failed to query call history", zap.Error(err), zap.String("queue_uuid", queueUUID))
		return nil, err
	}
	defer cursor.Close(ctx)

	var calls []LiveCall
	if err = cursor.All(ctx, &calls); err != nil {
		d.logger.Error("Failed to decode call history", zap.Error(err))
		return nil, err
	}
	return calls, nil
}
