package mongodb

import (
	"context"
	"fmt"

	"go.uber.org/zap"
)

// UpdateAgentUserDetail updates the user detail information for an agent
// This links the agent to user profile information for better tracking
func (d *DS) UpdateAgentUserDetail(ctx context.Context, agentName string, userDetail UserDetail) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")
	cleanName := cleanAgentName(agentName)

	filter := map[string]interface{}{
		"name": cleanName,
	}

	update := map[string]interface{}{
		"$set": map[string]interface{}{
			"user_detail": userDetail,
		},
	}

	result, err := collection.UpdateOne(ctx, filter, update)
	if err != nil {
		d.logger.Error("Failed to update agent user detail", zap.Error(err), zap.String("name", cleanName))
		return nil, err
	}

	if result.MatchedCount == 0 {
		d.logger.Warn("No agent found to update user detail", zap.String("name", cleanName))
		return nil, fmt.Errorf("agent not found: %s", cleanName)
	}

	d.logger.Info("Updated agent user detail",
		zap.String("name", cleanName),
		zap.String("user_uuid", userDetail.UserUUID),
	)

	// Retrieve and return updated agent
	agent := &Agent{}
	err = collection.FindOne(ctx, filter).Decode(agent)
	if err != nil {
		d.logger.Error("Failed to retrieve updated agent", zap.Error(err), zap.String("name", cleanName))
		return nil, err
	}

	return agent, nil
}

// GetAgentByUserUUID retrieves an agent by user UUID
// Useful for looking up which agent handles calls for a specific user
func (d *DS) GetAgentByUserUUID(ctx context.Context, userUUID string) (*Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")

	agent := &Agent{}
	err := collection.FindOne(ctx, map[string]interface{}{
		"user_detail.user_uuid": userUUID,
	}).Decode(agent)
	if err != nil {
		d.logger.Debug("Agent not found for user", zap.String("user_uuid", userUUID))
		return nil, err
	}

	return agent, nil
}

// GetAgentsByTeam retrieves all agents with a specific role in a queue
// Useful for supervisor views or team-based reports
func (d *DS) GetAgentsByTeam(ctx context.Context, queueUUID string, role string) ([]Agent, error) {
	collection := d.client.Database(d.database).Collection("agents")

	filter := map[string]interface{}{
		"queue_uuid":       queueUUID,
		"user_detail.role": role,
	}

	cursor, err := collection.Find(ctx, filter)
	if err != nil {
		d.logger.Error("Failed to find agents by team", zap.Error(err), zap.String("queue_uuid", queueUUID), zap.String("role", role))
		return nil, err
	}
	defer cursor.Close(ctx)

	var agents []Agent
	if err = cursor.All(ctx, &agents); err != nil {
		d.logger.Error("Failed to decode agents", zap.Error(err))
		return nil, err
	}

	return agents, nil
}
