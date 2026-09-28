package mongodb

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.uber.org/zap"
)

// InitializeAgentTimestampFields ensures all timestamp and count fields are initialized to 0
// Called during agent retrieval/operations to ensure data consistency
func (d *DS) InitializeAgentTimestampFields(ctx context.Context, agentName string) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")
	cleanName := cleanAgentName(agentName)

	// Use aggregate to check if fields exist
	agent := &Agent{}
	err := collection.FindOne(ctx, bson.M{"name": cleanName}).Decode(agent)
	if err != nil {
		d.logger.Debug("Agent not found", zap.String("name", cleanName))
		return nil, err
	}

	// Only update if any field is missing/zero
	updateFields := bson.M{}
	needsUpdate := false

	// Check and initialize each field
	if agent.LastBridgeStart == 0 {
		updateFields["last_bridge_start"] = 0
		needsUpdate = true
	}
	if agent.LastBridgeEnd == 0 {
		updateFields["last_bridge_end"] = 0
		needsUpdate = true
	}
	if agent.LastOfferedCall == 0 {
		updateFields["last_offered_call"] = 0
		needsUpdate = true
	}
	if agent.LastStatusChange == 0 {
		updateFields["last_status_change"] = 0
		needsUpdate = true
	}
	if agent.NoAnswerCount == 0 && agent.NoAnswerCount != 0 { // Only if explicitly unset (not just zero)
		updateFields["no_answer_count"] = 0
	} else if agent.NoAnswerCount < 0 {
		updateFields["no_answer_count"] = 0
		needsUpdate = true
	}
	if agent.CallsAnswered == 0 && agent.CallsAnswered != 0 {
		updateFields["calls_answered"] = 0
	} else if agent.CallsAnswered < 0 {
		updateFields["calls_answered"] = 0
		needsUpdate = true
	}

	// If any updates needed, apply them
	if needsUpdate {
		updateFields["updated_at"] = time.Now()
		update := bson.M{"$set": updateFields}

		_, err := collection.UpdateOne(ctx, bson.M{"name": cleanName}, update)
		if err != nil {
			d.logger.Warn("Failed to initialize agent fields", zap.Error(err), zap.String("name", cleanName))
		}

		// Retrieve updated agent
		err = collection.FindOne(ctx, bson.M{"name": cleanName}).Decode(agent)
		if err != nil {
			d.logger.Error("Failed to retrieve agent after initialization", zap.Error(err), zap.String("name", cleanName))
			return nil, err
		}
	}

	return agent, nil
}
