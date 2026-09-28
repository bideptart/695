package mongodb

import (
	"context"
	"fmt"
	"math/rand"
	"sort"
	"strconv"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

const defaultOfferReservationSeconds = 50

// cleanAgentName removes device suffixes (_web, _hw) from agent extension
func cleanAgentName(name string) string {
	// Remove _web and _hw suffixes using Replace
	cleanedName := strings.Replace(name, "_web", "", -1)
	cleanedName = strings.Replace(cleanedName, "_hw", "", -1)
	return cleanedName
}

func buildRequiredQueueScopedFilter(cleanName string, queueUUID string) (bson.M, error) {
	if strings.TrimSpace(queueUUID) == "" {
		return nil, fmt.Errorf("queue_uuid is required")
	}

	objID, err := primitive.ObjectIDFromHex(queueUUID)
	if err != nil {
		return nil, fmt.Errorf("invalid queue_uuid: %w", err)
	}

	return bson.M{
		"name":       cleanName,
		"queue_uuid": objID,
	}, nil
}

func normalizeRingStrategy(strategy string) string {
	normalized := strings.TrimSpace(strings.ToLower(strategy))
	normalized = strings.ReplaceAll(normalized, "_", "-")
	normalized = strings.Join(strings.Fields(normalized), "-")

	switch normalized {
	case "", "call-linear", "linear", "sequentially-by-agent-order":
		return "top-down"
	case "ringall", "ring-all":
		return "ring-all"
	case "longest-idle", "longest-idle-agent":
		return "longest-idle-agent"
	case "round-robin", "roundrobin":
		return "round-robin"
	case "top-down", "topdown":
		return "top-down"
	case "least-talk-time", "least-talk", "agent-with-least-talk-time":
		return "agent-with-least-talk-time"
	case "fewest-calls", "agent-with-fewest-call", "agent-with-fewest-calls":
		return "agent-with-fewest-calls"
	case "random":
		return "random"
	case "ring-progressively", "ring-progressive":
		return "ring-progressively"
	case "skill-based", "skill-based-agent", "skill-based-routing", "skill-based-ring", "skilled-based", "skill-based-selection":
		return "skill-based"
	default:
		return normalized
	}
}

func buildOfferReservationAvailabilityFilter(now time.Time) bson.A {
	return bson.A{
		bson.M{"offer_call_uuid": bson.M{"$exists": false}},
		bson.M{"offer_call_uuid": ""},
		bson.M{"offer_expires_at": bson.M{"$exists": false}},
		bson.M{"offer_expires_at": bson.M{"$lte": now}},
	}
}

func buildAgentBusyFilter(name string) bson.M {
	return bson.M{
		"name": name,
		"$or": bson.A{
			bson.M{"status": bson.M{"$in": []string{"OnCall", "Wrap-Up"}}},
			bson.M{"state": bson.M{"$in": []string{"Receiving", "wrapping-up"}}},
		},
	}
}

func resolveOfferReservationSeconds(agent Agent, requestedSeconds int) int {
	resolvedSeconds := requestedSeconds
	if resolvedSeconds <= 0 {
		resolvedSeconds = defaultOfferReservationSeconds
	}

	if agent.UserDetail.Timeout != "" {
		if agentTimeout, err := strconv.Atoi(strings.TrimSpace(agent.UserDetail.Timeout)); err == nil && agentTimeout > resolvedSeconds {
			resolvedSeconds = agentTimeout
		}
	}

	return resolvedSeconds + 5
}

func sortAgentsByStrategy(agents []Agent, strategy string) {
	strategy = normalizeRingStrategy(strategy)
	if len(agents) <= 1 {
		return
	}

	effectiveIdleTime := func(agent Agent) time.Time {
		if !agent.LastIdleTime.IsZero() {
			return agent.LastIdleTime
		}
		return time.Time{}
	}

	moveAgentToFront := func(index int) {
		if index <= 0 || index >= len(agents) {
			return
		}
		selected := agents[index]
		copy(agents[1:index+1], agents[0:index])
		agents[0] = selected
	}

	rotateFromIndex := func(start int) {
		if start <= 0 || start >= len(agents) {
			return
		}
		rotated := append([]Agent{}, agents[start:]...)
		rotated = append(rotated, agents[:start]...)
		copy(agents, rotated)
	}

	byName := func(i, j int) bool {
		return agents[i].Name < agents[j].Name
	}

	byStoredOrder := func(i, j int) bool {
		leftCreatedAt := agents[i].CreatedAt
		rightCreatedAt := agents[j].CreatedAt
		if !leftCreatedAt.Equal(rightCreatedAt) {
			return leftCreatedAt.Before(rightCreatedAt)
		}
		return agents[i].ID.Hex() < agents[j].ID.Hex()
	}

	switch strategy {
	case "ring-progressively", "top-down", "linear":
		// Keep query order as-is.
		return
	case "ring-all", "skill-based":
		sort.SliceStable(agents, byStoredOrder)
	case "longest-idle-agent":
		longestIdleIndex := 0
		for i := 1; i < len(agents); i++ {
			currentIdle := effectiveIdleTime(agents[i])
			bestIdle := effectiveIdleTime(agents[longestIdleIndex])
			if currentIdle.Before(bestIdle) ||
				(currentIdle.Equal(bestIdle) && agents[i].Name < agents[longestIdleIndex].Name) {
				longestIdleIndex = i
			}
		}
		moveAgentToFront(longestIdleIndex)
	case "round-robin":
		startIndex := 0
		for i := 1; i < len(agents); i++ {
			if agents[i].LastOfferedCall < agents[startIndex].LastOfferedCall ||
				(agents[i].LastOfferedCall == agents[startIndex].LastOfferedCall &&
					agents[i].Name < agents[startIndex].Name) {
				startIndex = i
			}
		}
		rotateFromIndex(startIndex)
	case "agent-with-least-talk-time":
		sort.SliceStable(agents, func(i, j int) bool {
			if agents[i].TotalTalkTime != agents[j].TotalTalkTime {
				return agents[i].TotalTalkTime < agents[j].TotalTalkTime
			}
			if agents[i].CallsAnswered != agents[j].CallsAnswered {
				return agents[i].CallsAnswered < agents[j].CallsAnswered
			}
			return byName(i, j)
		})
	case "agent-with-fewest-calls":
		sort.SliceStable(agents, func(i, j int) bool {
			if agents[i].CallsAnswered != agents[j].CallsAnswered {
				return agents[i].CallsAnswered < agents[j].CallsAnswered
			}
			if agents[i].TotalTalkTime != agents[j].TotalTalkTime {
				return agents[i].TotalTalkTime < agents[j].TotalTalkTime
			}
			return byName(i, j)
		})
	case "random":
		rng := rand.New(rand.NewSource(time.Now().UnixNano()))
		rng.Shuffle(len(agents), func(i, j int) {
			agents[i], agents[j] = agents[j], agents[i]
		})
	default:
		sort.SliceStable(agents, byStoredOrder)
	}
}

func (d *DS) GetAgent(ctx context.Context, name string) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")
	// Clean agent name by removing device suffixes
	cleanName := cleanAgentName(name)
	agent := &Agent{}
	findOpts := options.FindOne().SetSort(bson.D{
		{Key: "updated_at", Value: -1},
		{Key: "_id", Value: -1},
	})
	err := collection.FindOne(ctx, bson.M{"name": cleanName}, findOpts).Decode(agent)
	if err != nil {
		d.logger.Debug("Agent not found", zap.String("name", cleanName), zap.String("original_name", name))
		return nil, err
	}

	// Ensure all timestamp and count fields are initialized
	// This is a non-blocking operation - if it fails, we still return the agent
	if agent, err := d.InitializeAgentTimestampFields(ctx, cleanName); err == nil {
		return agent, nil
	}

	return agent, nil
}

// RecordAgentCallEnd records when an agent completes a call
// Updates total_calls, total_talk_time, and sets last_idle_time
// Also initializes timestamp fields to ensure data consistency
func (d *DS) RecordAgentCallEnd(ctx context.Context, name string, talkTimeSeconds int64, queueUUID string) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")
	cleanName := cleanAgentName(name)

	filter, err := buildRequiredQueueScopedFilter(cleanName, queueUUID)
	if err != nil {
		d.logger.Error("Invalid queue-scoped filter for agent call end", zap.Error(err), zap.String("name", cleanName), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	now := time.Now()
	update := bson.M{
		"$inc": bson.M{
			"total_calls":       1,
			"total_talk_time":   talkTimeSeconds,
			"total_calls_today": 1,
			"calls_answered":    1,
		},
		"$set": bson.M{
			"last_idle_time":     now,
			"last_bridge_end":    now.Unix(),
			"last_status_change": now.Unix(),
			"updated_at":         now,
		},
	}

	result, err := collection.UpdateOne(ctx, filter, update)
	if err != nil {
		d.logger.Error("Failed to record agent call end", zap.Error(err), zap.String("name", cleanName))
		return nil, err
	}

	if result.ModifiedCount == 0 {
		d.logger.Warn("No agent found to record call end", zap.String("name", cleanName))
		return nil, fmt.Errorf("agent not found: %s", cleanName)
	}

	d.logger.Info("Recorded agent call end",
		zap.String("name", cleanName),
		zap.Int64("talk_time", talkTimeSeconds),
		zap.Int64("total_talk_time", 0), // Will be shown in retrieved agent
	)

	agent := &Agent{}
	err = collection.FindOne(ctx, filter).Decode(agent)
	if err != nil {
		d.logger.Error("Failed to retrieve agent after call end", zap.Error(err), zap.String("name", cleanName))
		return nil, err
	}

	return agent, nil
}

// GetAgentsByStrategy returns agents sorted according to the specified routing strategy
func (d *DS) GetAgentsByStrategy(ctx context.Context, queueUUID string, strategy string) ([]Agent, error) {
	return d.GetAgentsByQueueStrategyAndSkill(ctx, queueUUID, strategy, "")
}

func (d *DS) GetAgentsByQueue(ctx context.Context, queueUUID string) ([]Agent, error) {
	return d.GetAgentsByQueueStrategyAndSkill(ctx, queueUUID, "top-down", "")
}

func (d *DS) GetAgentsByQueueAndSkill(ctx context.Context, queueUUID string, skill string) ([]Agent, error) {
	return d.GetAgentsByQueueStrategyAndSkill(ctx, queueUUID, "top-down", skill)
}

func (d *DS) GetAgentsByQueueStrategyAndSkill(ctx context.Context, queueUUID string, strategy string, skill string) ([]Agent, error) {
	agentsCollection := d.client.Database(d.database).Collection("agents")
	normalizedStrategy := normalizeRingStrategy(strategy)
	now := time.Now().UTC()

	// Parse queue UUID from hex string
	objID, err := primitive.ObjectIDFromHex(queueUUID)
	if err != nil {
		d.logger.Error("Invalid queue UUID", zap.Error(err), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	// First, find all available agents in the specified queue
	filter := bson.M{
		"queue_uuid": objID,
		"status":     "Available",
		"state":      bson.M{"$in": []string{"Waiting", "Idle", "Ready"}},
		"$or":        buildOfferReservationAvailabilityFilter(now),
	}

	cursor, err := agentsCollection.Find(ctx, filter)
	if err != nil {
		d.logger.Error("Failed to find agents for queue", zap.Error(err), zap.String("queue_uuid", queueUUID))
		return nil, err
	}
	defer cursor.Close(ctx)

	var agents []Agent
	if err = cursor.All(ctx, &agents); err != nil {
		d.logger.Error("Failed to decode agents", zap.Error(err))
		return nil, err
	}

	// Each queue has its own agent document. A busy state in any membership
	// means the user must not receive another queue offer.
	var availableAgents []Agent
	for _, agent := range agents {
		busyCount, err := agentsCollection.CountDocuments(ctx, buildAgentBusyFilter(agent.Name))

		if err != nil {
			d.logger.Warn("Failed to check agent busy status", zap.Error(err), zap.String("name", agent.Name))
			continue
		}

		if busyCount == 0 {
			availableAgents = append(availableAgents, agent)
		}
	}

	// Tiers are no longer part of queue-agent selection; apply strategy directly
	// over the filtered available agents from this queue.
	sortAgentsByStrategy(availableAgents, normalizedStrategy)

	d.logger.Debug("Retrieved agents for queue",
		zap.String("queue_uuid", queueUUID),
		zap.String("strategy", normalizedStrategy),
		zap.Int("total_in_queue", len(agents)),
		zap.Int("available_count", len(availableAgents)),
	)

	return availableAgents, nil
}

func (d *DS) GetReservedAgentsByCall(ctx context.Context, queueUUID string, callUUID string, strategy string) ([]Agent, error) {
	agentsCollection := d.client.Database(d.database).Collection("agents")
	normalizedCallUUID := strings.TrimSpace(callUUID)
	if normalizedCallUUID == "" {
		return nil, nil
	}

	objID, err := primitive.ObjectIDFromHex(queueUUID)
	if err != nil {
		d.logger.Error("Invalid queue UUID for reserved agent lookup", zap.Error(err), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	now := time.Now().UTC()
	filter := bson.M{
		"queue_uuid":      objID,
		"offer_call_uuid": normalizedCallUUID,
		"$or": bson.A{
			bson.M{"offer_expires_at": bson.M{"$exists": false}},
			bson.M{"offer_expires_at": bson.M{"$gt": now}},
		},
	}

	cursor, err := agentsCollection.Find(ctx, filter)
	if err != nil {
		d.logger.Error("Failed to find reserved agents", zap.Error(err), zap.String("queue_uuid", queueUUID), zap.String("call_uuid", normalizedCallUUID))
		return nil, err
	}
	defer cursor.Close(ctx)

	var agents []Agent
	if err = cursor.All(ctx, &agents); err != nil {
		d.logger.Error("Failed to decode reserved agents", zap.Error(err), zap.String("queue_uuid", queueUUID), zap.String("call_uuid", normalizedCallUUID))
		return nil, err
	}

	sortAgentsByStrategy(agents, strategy)
	return agents, nil
}

func (d *DS) ReserveAgentForCall(ctx context.Context, name string, callUUID string, requestedSeconds int) (bool, error) {
	collection := d.client.Database(d.database).Collection("agents")
	cleanName := cleanAgentName(name)
	normalizedCallUUID := strings.TrimSpace(callUUID)
	if cleanName == "" || normalizedCallUUID == "" {
		return false, nil
	}

	if busyCount, err := collection.CountDocuments(ctx, buildAgentBusyFilter(cleanName)); err != nil {
		d.logger.Error("Failed to check agent busy state for reservation", zap.Error(err), zap.String("name", cleanName), zap.String("call_uuid", normalizedCallUUID))
		return false, err
	} else if busyCount > 0 {
		return false, nil
	}

	now := time.Now().UTC()
	totalCount, err := collection.CountDocuments(ctx, bson.M{"name": cleanName})
	if err != nil {
		d.logger.Error("Failed to count agent memberships for reservation", zap.Error(err), zap.String("name", cleanName), zap.String("call_uuid", normalizedCallUUID))
		return false, err
	}
	if totalCount == 0 {
		return false, nil
	}

	reservationFilter := bson.M{
		"name":   cleanName,
		"status": bson.M{"$nin": []string{"OnCall", "Wrap-Up"}},
		"state":  bson.M{"$nin": []string{"Receiving", "wrapping-up"}},
		"$or": append(
			buildOfferReservationAvailabilityFilter(now),
			bson.M{"offer_call_uuid": normalizedCallUUID},
		),
	}
	anchorAgent := &Agent{}
	if err := collection.FindOne(ctx, bson.M{"name": cleanName}).Decode(anchorAgent); err != nil {
		d.logger.Error("Failed to load agent anchor for reservation", zap.Error(err), zap.String("name", cleanName), zap.String("call_uuid", normalizedCallUUID))
		return false, err
	}

	expiresAt := now.Add(time.Duration(resolveOfferReservationSeconds(*anchorAgent, requestedSeconds)) * time.Second)
	update := bson.M{
		"$set": bson.M{
			"offer_call_uuid":   normalizedCallUUID,
			"offer_reserved_at": now,
			"offer_expires_at":  expiresAt,
			"updated_at":        now,
		},
	}

	result, err := collection.UpdateMany(ctx, reservationFilter, update)
	if err != nil {
		d.logger.Error("Failed to reserve agent for call", zap.Error(err), zap.String("name", cleanName), zap.String("call_uuid", normalizedCallUUID))
		return false, err
	}

	if result.MatchedCount != totalCount {
		if _, releaseErr := d.ReleaseAgentReservationsByCall(ctx, normalizedCallUUID); releaseErr != nil {
			d.logger.Warn("Failed to roll back partial agent reservation", zap.Error(releaseErr), zap.String("name", cleanName), zap.String("call_uuid", normalizedCallUUID))
		}
		d.logger.Debug("Agent reservation skipped due to concurrent claim or active status",
			zap.String("name", cleanName),
			zap.String("call_uuid", normalizedCallUUID),
			zap.Int64("matched", result.MatchedCount),
			zap.Int64("total", totalCount),
		)
		return false, nil
	}

	d.logger.Info("Reserved agent for queue call",
		zap.String("name", cleanName),
		zap.String("call_uuid", normalizedCallUUID),
		zap.Time("offer_expires_at", expiresAt),
		zap.Int64("queue_memberships", totalCount),
	)
	return true, nil
}

func (d *DS) ReleaseAgentReservationsByCall(ctx context.Context, callUUID string) (int64, error) {
	collection := d.client.Database(d.database).Collection("agents")
	normalizedCallUUID := strings.TrimSpace(callUUID)
	if normalizedCallUUID == "" {
		return 0, nil
	}

	now := time.Now().UTC()
	if _, err := collection.UpdateMany(
		ctx,
		bson.M{"offer_call_uuid": normalizedCallUUID, "status": "Available", "state": "Receiving"},
		bson.M{"$set": bson.M{"state": "Waiting", "updated_at": now}},
	); err != nil {
		d.logger.Error("Failed to normalize receiving agents before reservation release", zap.Error(err), zap.String("call_uuid", normalizedCallUUID))
		return 0, err
	}

	result, err := collection.UpdateMany(
		ctx,
		bson.M{"offer_call_uuid": normalizedCallUUID},
		bson.M{
			"$unset": bson.M{
				"offer_call_uuid":   "",
				"offer_reserved_at": "",
				"offer_expires_at":  "",
			},
			"$set": bson.M{
				"updated_at": now,
			},
		},
	)
	if err != nil {
		d.logger.Error("Failed to release agent reservations by call", zap.Error(err), zap.String("call_uuid", normalizedCallUUID))
		return 0, err
	}

	if result.ModifiedCount > 0 {
		d.logger.Info("Released agent reservations for call", zap.String("call_uuid", normalizedCallUUID), zap.Int64("modified", result.ModifiedCount))
	}

	return result.ModifiedCount, nil
}

func (d *DS) UpdateAgentState(ctx context.Context, name string, state string, queueUUID string) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")
	// Clean agent name by removing device suffixes
	cleanName := cleanAgentName(name)

	queueFilter, err := buildRequiredQueueScopedFilter(cleanName, queueUUID)
	if err != nil {
		d.logger.Error("Invalid queue-scoped filter for agent state update", zap.Error(err), zap.String("name", cleanName), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	updateFields := bson.M{"state": state, "updated_at": time.Now()}

	// When call is offered to agent (state changes to "Receiving"), record the offered time
	if state == "Receiving" {
		updateFields["last_offered_call"] = time.Now().Unix()
	}

	// When agent rejects/misses call (state changes from Receiving to Waiting/Available),
	// record it as a no-answer if it was previously receiving
	if state == "Waiting" || state == "Available" {
		receivingCount, err := collection.CountDocuments(ctx, bson.M{
			"name":       cleanName,
			"queue_uuid": queueFilter["queue_uuid"],
			"state":      "Receiving",
		})
		if err == nil && receivingCount > 0 {
			// Agent was receiving a call and is now going back to waiting/available = no-answer
			// This will be handled by RecordAgentNoAnswer
			d.logger.Debug("Agent transitioned from Receiving to waiting/available - no-answer detected", zap.String("name", cleanName))
		}
	}

	update := bson.M{"$set": updateFields}
	result, err := collection.UpdateOne(ctx, queueFilter, update)
	if err != nil {
		d.logger.Error("Failed to update agent state", zap.Error(err), zap.String("name", cleanName), zap.String("original_name", name), zap.String("queue_uuid", queueUUID))
		return nil, err
	}
	if result.MatchedCount == 0 {
		d.logger.Warn("No agent found to update state", zap.String("name", cleanName), zap.String("state", state), zap.String("queue_uuid", queueUUID))
		return nil, fmt.Errorf("agent not found: %s", cleanName)
	}
	d.logger.Info("Updated agent state",
		zap.String("name", cleanName),
		zap.String("state", state),
		zap.String("queue_uuid", queueUUID),
	)

	agent := &Agent{}
	if err := collection.FindOne(ctx, queueFilter).Decode(agent); err != nil {
		d.logger.Error("Failed to retrieve updated agent state", zap.Error(err), zap.String("name", cleanName), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	return agent, nil
}

func (d *DS) UpdateAgentStatusWithQueue(ctx context.Context, name string, status string, state string, queueUUID string) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")

	// Clean agent name by removing device suffixes
	cleanName := cleanAgentName(name)

	queueFilter, err := buildRequiredQueueScopedFilter(cleanName, queueUUID)
	if err != nil {
		d.logger.Error("Invalid queue-scoped filter for agent status update", zap.Error(err), zap.String("name", cleanName), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	// Build update with status and state, including timestamp initialization
	now := time.Now()
	updateFields := bson.M{
		"status":             status,
		"last_status_change": now.Unix(),
		"updated_at":         now,
	}
	if state != "" {
		updateFields["state"] = state
	}

	// When agent accepts call and status changes to "On Queue Call", record bridge start time
	if status == "On Queue Call" {
		updateFields["last_bridge_start"] = now.Unix()
	}

	// Build $setOnInsert fields - only initialize fields that aren't being set
	setOnInsertFields := bson.M{
		"last_bridge_end":   0,
		"last_offered_call": 0,
		"no_answer_count":   0,
		"calls_answered":    0,
	}

	// Only initialize last_bridge_start if we're not actively setting it
	if status != "On Queue Call" {
		setOnInsertFields["last_bridge_start"] = 0
	}

	// Build update with $setOnInsert at top level (not nested in $set)
	update := bson.M{
		"$set":         updateFields,
		"$setOnInsert": setOnInsertFields,
	}

	result, err := collection.UpdateOne(ctx, queueFilter, update)
	if err != nil {
		d.logger.Error("Failed to update agent status", zap.Error(err), zap.String("name", cleanName), zap.String("original_name", name), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	if result.MatchedCount == 0 {
		d.logger.Warn("No agent found to update", zap.String("name", cleanName), zap.String("original_name", name), zap.String("queue_uuid", queueUUID))
		return nil, fmt.Errorf("agent not found: %s", cleanName)
	}

	d.logger.Info("Updated agent status", zap.String("name", cleanName), zap.String("status", status), zap.String("state", state), zap.String("queue_uuid", queueUUID))

	// Retrieve the updated agent - use the same filter to ensure consistency
	agent := &Agent{}
	err = collection.FindOne(ctx, queueFilter).Decode(agent)
	if err != nil {
		d.logger.Error("Failed to retrieve updated agent", zap.Error(err), zap.String("name", cleanName), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	return agent, nil
}

// SetAgentOnCall sets agent status to "OnCall" when call is answered
// Updates last_bridge_start, last_status_change, and last_offered_call timestamps
// Also resets no_answer_count since call was answered.
// Only the queue membership that answered is transitioned to OnCall.
func (d *DS) SetAgentOnCall(ctx context.Context, name string, queueUUID string, callUUID string) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")
	cleanName := cleanAgentName(name)

	// Parse queue UUID from hex string
	objID, err := primitive.ObjectIDFromHex(queueUUID)
	if err != nil {
		d.logger.Error("Invalid queue UUID", zap.Error(err), zap.String("queue_uuid", queueUUID))
		return nil, err
	}
	normalizedCallUUID := strings.TrimSpace(callUUID)
	filter := bson.M{"name": cleanName, "queue_uuid": objID}

	now := time.Now()
	update := bson.M{
		"$set": bson.M{
			"status":             "OnCall",
			"last_bridge_start":  now.Unix(),
			"last_offered_call":  now.Unix(),
			"last_status_change": now.Unix(),
			"no_answer_count":    0, // Reset no-answer count when agent answers
			"updated_at":         now,
		},
		"$unset": bson.M{
			"offer_call_uuid":   "",
			"offer_reserved_at": "",
			"offer_expires_at":  "",
		},
	}

	if normalizedCallUUID != "" {
		filter["offer_call_uuid"] = normalizedCallUUID
	}

	result, err := collection.UpdateMany(ctx, filter, update)
	if err != nil {
		d.logger.Error("Failed to set agent OnCall", zap.Error(err), zap.String("name", cleanName))
		return nil, err
	}

	if result.MatchedCount == 0 {
		d.logger.Warn("No agent found to set OnCall", zap.String("name", cleanName))
		return nil, fmt.Errorf("agent not found: %s", cleanName)
	}

	d.logger.Info("Set agent OnCall for queue membership",
		zap.String("name", cleanName),
		zap.String("queue_uuid", queueUUID),
		zap.Int64("matched", result.MatchedCount),
		zap.Int64("modified", result.ModifiedCount),
	)

	return d.GetAgent(ctx, cleanName)
}

// SetAgentAvailable sets agent status back to "Available" after call ends
// Used when agent completes a call and becomes available again.
// Only the queue membership completing wrap-up becomes available.
func (d *DS) SetAgentAvailable(ctx context.Context, name string, queueUUID string, callUUID string) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")
	cleanName := cleanAgentName(name)
	// Parse queue UUID from hex string
	objID, err := primitive.ObjectIDFromHex(queueUUID)
	if err != nil {
		d.logger.Error("Invalid queue UUID", zap.Error(err), zap.String("queue_uuid", queueUUID))
		return nil, err
	}

	filter := bson.M{"name": cleanName, "queue_uuid": objID, "status": bson.M{"$in": []string{"Wrap-Up", "On break"}}}

	now := time.Now()
	update := bson.M{
		"$set": bson.M{
			"status":             "Available",
			"state":              "Idle",
			"last_status_change": now.Unix(),
			"updated_at":         now,
		},
	}

	result, err := collection.UpdateMany(ctx, filter, update)
	if err != nil {
		d.logger.Error("Failed to set agent Available", zap.Error(err), zap.String("name", cleanName))
		return nil, err
	}
	queueAgent := &Agent{}
	if err := collection.FindOne(ctx, bson.M{"name": cleanName, "queue_uuid": objID}).Decode(queueAgent); err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		d.logger.Error("Failed to retrieve queue agent after availability update", zap.Error(err), zap.String("name", cleanName), zap.String("queue_uuid", queueUUID))
		return nil, err
	}
	if result.MatchedCount == 0 {
		d.logger.Debug("No agent in Wrap-Up to set Available; skipping", zap.String("name", cleanName), zap.String("queue_uuid", queueUUID))
		return queueAgent, nil
	}

	d.logger.Info("Set agent Available for queue membership",
		zap.String("name", cleanName),
		zap.String("queue_uuid", queueUUID),
		zap.Int64("matched", result.MatchedCount),
		zap.Int64("modified", result.ModifiedCount),
	)

	return queueAgent, nil
}

// SetAgentWrappingUp sets agent status to Wrap-Up with wrap-up timing info
// Only the queue membership that handled the call enters wrap-up.
func (d *DS) SetAgentWrappingUp(ctx context.Context, name string, queueUUID string, callUUID string, wrapUpDurationSeconds int64) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")
	cleanName := cleanAgentName(name)

	// Parse queue UUID from hex string
	objID, err := primitive.ObjectIDFromHex(queueUUID)
	if err != nil {
		d.logger.Error("Invalid queue UUID", zap.Error(err), zap.String("queue_uuid", queueUUID))
		return nil, err
	}
	filter := bson.M{"name": cleanName, "queue_uuid": objID}

	now := time.Now()
	wrapUpEnd := now.Add(time.Duration(wrapUpDurationSeconds) * time.Second)
	update := bson.M{
		"$set": bson.M{
			"status":             "Wrap-Up",
			"state":              "wrapping-up",
			"last_status_change": now.Unix(),
			"wrap_up_start_time": now.Unix(),
			"wrap_up_end_time":   wrapUpEnd.Unix(),
			"updated_at":         now,
		},
	}

	result, err := collection.UpdateMany(ctx, filter, update)
	if err != nil {
		d.logger.Error("Failed to set agent Wrap-Up", zap.Error(err), zap.String("name", cleanName))
		return nil, err
	}
	if result.MatchedCount == 0 {
		d.logger.Warn("No agent found to set Wrap-Up", zap.String("name", cleanName))
		return nil, fmt.Errorf("agent not found: %s", cleanName)
	}

	d.logger.Info("Set agent Wrap-Up across queue memberships",
		zap.String("name", cleanName),
		zap.String("queue_uuid", queueUUID),
		zap.Int64("matched", result.MatchedCount),
		zap.Int64("modified", result.ModifiedCount),
	)

	return d.GetAgent(ctx, cleanName)
}
