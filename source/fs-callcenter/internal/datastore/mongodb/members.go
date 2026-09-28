package mongodb

import (
	"context"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

func (d *DS) AddMember(ctx context.Context, member *Member) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	member.CreatedAt = time.Now()
	member.UpdatedAt = time.Now()
	member.Status = "waiting"

	result, err := collection.InsertOne(ctx, member)
	if err != nil {
		d.logger.Error("Failed to add member", zap.Error(err), zap.String("uuid", member.UUID))
		return nil, err
	}

	member.ID = result.InsertedID.(primitive.ObjectID)
	d.logger.Info("Added member to queue", zap.String("uuid", member.UUID), zap.String("queue", member.Queue))
	return member, nil
}

func (d *DS) GetMember(ctx context.Context, uuid string) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	member := &Member{}
	err := collection.FindOne(ctx, bson.M{"uuid": uuid}).Decode(member)
	if err != nil {
		d.logger.Debug("Member not found", zap.String("uuid", uuid))
		return nil, err
	}
	return member, nil
}

func (d *DS) GetWaitingMembers(ctx context.Context, queue string) ([]Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	opts := options.Find().SetSort(bson.M{"joined_at": 1})
	cursor, err := collection.Find(ctx, bson.M{
		"queue":  queue,
		"status": bson.M{"$in": []string{"waiting", "offered"}},
	}, opts)
	if err != nil {
		d.logger.Error("Failed to query waiting members", zap.Error(err), zap.String("queue", queue))
		return nil, err
	}
	defer cursor.Close(ctx)

	var members []Member
	if err = cursor.All(ctx, &members); err != nil {
		d.logger.Error("Failed to decode waiting members", zap.Error(err))
		return nil, err
	}
	return members, nil
}

func (d *DS) GetQueueDepth(ctx context.Context, queue string) (int, error) {
	collection := d.client.Database(d.database).Collection("members")
	count, err := collection.CountDocuments(ctx, bson.M{
		"queue":  queue,
		"status": bson.M{"$in": []string{"waiting", "offered"}},
	})
	if err != nil {
		d.logger.Error("Failed to get queue depth", zap.Error(err), zap.String("queue", queue))
		return 0, err
	}
	return int(count), nil
}

func (d *DS) UpsertQueueMemberWaiting(ctx context.Context, member *Member) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	now := time.Now()

	setOnInsert := bson.M{
		"uuid":             member.UUID,
		"session_uuid":     member.SessionUUID,
		"queue_uuid":       member.QueueUUID,
		"queue":            member.Queue,
		"is_vip":           member.IsVIP,
		"caller_name":      member.CallerName,
		"caller_number":    member.CallerNumber,
		"caller_unique_id": member.CallerUniqueID,
		"status":           "waiting",
		"joined_at":        now,
		"channel_uuid":     member.ChannelUUID,
		"sip_call_id":      member.SIPCallID,
		"company_uuid":     member.CompanyUUID,
		"created_at":       now,
	}

	setFields := bson.M{
		"updated_at": now,
	}
	// Avoid $set/$setOnInsert collisions on initial upsert. These mutable fields
	// are only updated when the member already exists and carries a stale value.
	if member.Queue != "" {
		setFields["queue"] = member.Queue
	}
	if !member.QueueUUID.IsZero() {
		setFields["queue_uuid"] = member.QueueUUID
	}
	if member.CallerName != "" {
		setFields["caller_name"] = member.CallerName
	}
	if member.CallerNumber != "" {
		setFields["caller_number"] = member.CallerNumber
	}
	if member.CallerUniqueID != "" {
		setFields["caller_unique_id"] = member.CallerUniqueID
	}
	if member.ChannelUUID != "" {
		setFields["channel_uuid"] = member.ChannelUUID
	}
	if member.SIPCallID != "" {
		setFields["sip_call_id"] = member.SIPCallID
	}
	if !member.CompanyUUID.IsZero() {
		setFields["company_uuid"] = member.CompanyUUID
	}
	if member.IsVIP {
		setFields["is_vip"] = true
	}

	for key := range setOnInsert {
		delete(setFields, key)
	}

	opts := options.FindOneAndUpdate().SetUpsert(true).SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"uuid": member.UUID},
		bson.M{"$setOnInsert": setOnInsert, "$set": setFields},
		opts,
	)

	updated := &Member{}
	if err := result.Decode(updated); err != nil {
		d.logger.Error("Failed to upsert queue member waiting", zap.Error(err), zap.String("uuid", member.UUID))
		return nil, err
	}
	d.logger.Info("Upserted queue member waiting", zap.String("uuid", member.UUID), zap.String("queue", member.Queue))
	return updated, nil
}

func (d *DS) GetOfferedMember(ctx context.Context, queue string) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	opts := options.FindOne().SetSort(bson.D{
		{Key: "offered_at", Value: 1},
		{Key: "joined_at", Value: 1},
	})

	member := &Member{}
	err := collection.FindOne(ctx, bson.M{"queue": queue, "status": "offered"}, opts).Decode(member)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		d.logger.Error("Failed to get offered member", zap.Error(err), zap.String("queue", queue))
		return nil, err
	}
	return member, nil
}

func (d *DS) GetMemberByQueueAndSIPCallID(ctx context.Context, queue string, sipCallID string, statuses []string) (*Member, error) {
	if strings.TrimSpace(queue) == "" || strings.TrimSpace(sipCallID) == "" {
		return nil, nil
	}

	collection := d.client.Database(d.database).Collection("members")
	filter := bson.M{
		"queue":       queue,
		"sip_call_id": sipCallID,
	}
	if len(statuses) > 0 {
		filter["status"] = bson.M{"$in": statuses}
	}

	opts := options.FindOne().SetSort(bson.D{
		{Key: "updated_at", Value: -1},
		{Key: "joined_at", Value: -1},
	})

	member := &Member{}
	err := collection.FindOne(ctx, filter, opts).Decode(member)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		d.logger.Error("Failed to get member by queue and sip_call_id", zap.Error(err), zap.String("queue", queue), zap.String("sip_call_id", sipCallID))
		return nil, err
	}
	return member, nil
}

func (d *DS) GetLatestMemberByQueueAndStatuses(ctx context.Context, queue string, statuses []string) (*Member, error) {
	if strings.TrimSpace(queue) == "" {
		return nil, nil
	}

	collection := d.client.Database(d.database).Collection("members")
	filter := bson.M{"queue": queue}
	if len(statuses) > 0 {
		filter["status"] = bson.M{"$in": statuses}
	}

	opts := options.FindOne().SetSort(bson.D{
		{Key: "updated_at", Value: -1},
		{Key: "joined_at", Value: -1},
	})

	member := &Member{}
	err := collection.FindOne(ctx, filter, opts).Decode(member)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		d.logger.Error("Failed to get latest member by queue and statuses", zap.Error(err), zap.String("queue", queue))
		return nil, err
	}
	return member, nil
}

func (d *DS) GetPriorityWaitingMember(ctx context.Context, queue string) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	opts := options.FindOne().SetSort(bson.D{
		{Key: "is_vip", Value: -1},
		{Key: "joined_at", Value: 1},
		{Key: "created_at", Value: 1},
	})

	member := &Member{}
	err := collection.FindOne(ctx, bson.M{"queue": queue, "status": "waiting"}, opts).Decode(member)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		d.logger.Error("Failed to get priority waiting member", zap.Error(err), zap.String("queue", queue))
		return nil, err
	}
	return member, nil
}

func (d *DS) MarkMemberOffered(ctx context.Context, uuid string) (*Member, error) {
	return d.MarkMemberOfferedWithAssignment(ctx, uuid, "")
}

func (d *DS) MarkMemberOfferedWithAssignment(ctx context.Context, uuid string, offeredAgent string) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	now := time.Now()
	// normalizedOfferedAgents := make([]string, 0, len(offeredAgents))
	// seenAgents := make(map[string]struct{}, len(offeredAgents))
	// for _, rawAgent := range offeredAgents {
	// 	trimmedAgent := strings.TrimSpace(rawAgent)
	// 	if trimmedAgent == "" {
	// 		continue
	// 	}
	// 	if _, exists := seenAgents[trimmedAgent]; exists {
	// 		continue
	// 	}
	// 	seenAgents[trimmedAgent] = struct{}{}
	// 	normalizedOfferedAgents = append(normalizedOfferedAgents, trimmedAgent)
	// }
	// if normalizedOfferedAgent == "" && len(normalizedOfferedAgents) > 0 {
	// 	normalizedOfferedAgent = normalizedOfferedAgents[0]
	// }
	// if normalizedOfferedAgent != "" {
	// 	if _, exists := seenAgents[normalizedOfferedAgent]; !exists {
	// 		normalizedOfferedAgents = append([]string{normalizedOfferedAgent}, normalizedOfferedAgents...)
	// 	}
	// }

	setFields := bson.M{
		"status":     "offered",
		"offered_at": now,
		"updated_at": now,
	}
	if offeredAgent != "" {
		setFields["offered_agent"] = offeredAgent
	}

	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{"uuid": uuid, "status": bson.M{"$in": []string{"waiting", "offered"}}},
		bson.M{"$set": setFields},
		opts,
	)

	member := &Member{}
	err := result.Decode(member)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		d.logger.Error("Failed to mark member offered", zap.Error(err), zap.String("uuid", uuid), zap.String("offered_agent", offeredAgent))
		return nil, err
	}
	d.logger.Info("Marked member offered",
		zap.String("uuid", uuid),
		zap.String("offered_agent", offeredAgent),
	)
	return member, nil
}

func (d *DS) UpdateMemberStatus(ctx context.Context, uuid string, status string) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	update := bson.M{"$set": bson.M{"status": status, "updated_at": time.Now()}}
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"uuid": uuid}, update, opts)

	member := &Member{}
	err := result.Decode(member)
	if err != nil {
		d.logger.Error("Failed to update member status", zap.Error(err), zap.String("uuid", uuid))
		return nil, err
	}
	d.logger.Info("Updated member status", zap.String("uuid", uuid), zap.String("status", status))
	return member, nil
}

func (d *DS) MarkMemberWaitingAfterBridgeFailed(ctx context.Context, uuid string) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	now := time.Now()
	update := bson.M{
		"$set": bson.M{
			"status":     "waiting",
			"updated_at": now,
		},
		"$unset": bson.M{
			"offered_at":     "",
			"offered_agent":  "",
			"offered_agents": "",
		},
	}
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(
		ctx,
		bson.M{
			"uuid":   uuid,
			"status": bson.M{"$in": []string{"offered", "waiting"}},
		},
		update,
		opts,
	)

	member := &Member{}
	err := result.Decode(member)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		d.logger.Error("Failed to requeue member after bridge-failed", zap.Error(err), zap.String("uuid", uuid))
		return nil, err
	}

	d.logger.Info("Member requeued after bridge-failed", zap.String("uuid", uuid), zap.String("status", member.Status))
	return member, nil
}

func (d *DS) UpdateMemberOnBridge(ctx context.Context, uuid string, agentName string, agentExtension string, bridgeUUID string) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	now := time.Now()
	update := bson.M{
		"$set": bson.M{
			"status":          "bridged",
			"agent_name":      agentName,
			"agent_extension": agentExtension,
			"answered_at":     now,
			"bridge_uuid":     bridgeUUID,
			"updated_at":      now,
		},
	}
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"uuid": uuid}, update, opts)

	member := &Member{}
	err := result.Decode(member)
	if err != nil {
		d.logger.Error("Failed to update member on bridge", zap.Error(err), zap.String("uuid", uuid))
		return nil, err
	}
	d.logger.Info("Member bridged to agent", zap.String("uuid", uuid), zap.String("agent", agentName))
	return member, nil
}

func (d *DS) MarkMemberCompleted(ctx context.Context, uuid string, cause string) error {
	collection := d.client.Database(d.database).Collection("members")
	now := time.Now()
	update := bson.M{
		"$set": bson.M{
			"status":           "completed",
			"completion_cause": cause,
			"completed_at":     now,
			"left_at":          now,
			"updated_at":       now,
		},
	}
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"uuid": uuid}, update, opts)

	member := &Member{}
	err := result.Decode(member)
	if err != nil {
		d.logger.Error("Failed to mark member completed", zap.Error(err), zap.String("uuid", uuid))
		return err
	}
	d.logger.Info("Member marked completed", zap.String("uuid", uuid), zap.String("cause", cause))
	return nil
}

func (d *DS) MarkMemberAbandoned(ctx context.Context, uuid string, cause string) (*Member, error) {
	collection := d.client.Database(d.database).Collection("members")
	now := time.Now()
	update := bson.M{
		"$set": bson.M{
			"status":          "abandoned",
			"abandoned_cause": cause,
			"left_at":         now,
			"updated_at":      now,
		},
	}
	opts := options.FindOneAndUpdate().SetReturnDocument(options.After)
	result := collection.FindOneAndUpdate(ctx, bson.M{"uuid": uuid}, update, opts)

	member := &Member{}
	err := result.Decode(member)
	if err != nil {
		d.logger.Error("Failed to mark member abandoned", zap.Error(err), zap.String("uuid", uuid))
		return nil, err
	}
	d.logger.Info("Member marked abandoned", zap.String("uuid", uuid), zap.String("cause", cause))
	return member, nil
}
