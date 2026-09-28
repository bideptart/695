package callcenter

import (
	"context"
	"fmt"

	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/datastore/mongodb"
	"github.com/nats-io/nats.go"
	"go.uber.org/zap"
)

type RoutingEngine struct {
	ds            *mongodb.DS
	logger        *zap.Logger
	natsConn      *nats.Conn
	pollingTicker int
}

func NewRoutingEngine(ds *mongodb.DS, natsConn *nats.Conn, pollingInterval int, logger *zap.Logger) *RoutingEngine {
	return &RoutingEngine{
		ds:            ds,
		logger:        logger,
		natsConn:      natsConn,
		pollingTicker: pollingInterval,
	}
}

// RouteIncomingCall handles incoming call routing to queue
func (re *RoutingEngine) RouteIncomingCall(ctx context.Context, callerUUID string, queueName string, callerNumber string, callerName string) (*RoutingResult, error) {
	result := &RoutingResult{}

	// Get available agents
	agents, err := re.ds.GetAgentsByQueue(ctx, queueName)
	if err != nil {
		re.logger.Error("Failed to get agents for queue", zap.String("queue", queueName), zap.Error(err))
		return result, err
	}

	// Find first available agent
	for _, agent := range agents {
		if agent.Status == "Available" {
			result.AgentFound = true
			result.AgentName = agent.Name
			re.logger.Info("Found available agent", zap.String("agent", agent.Name), zap.String("queue", queueName))
			return result, nil
		}
	}

	// No agent available - caller must wait
	depth, err := re.ds.GetQueueDepth(ctx, queueName)
	if err != nil {
		re.logger.Error("Failed to get queue depth", zap.String("queue", queueName), zap.Error(err))
	}

	result.AgentFound = false
	result.MustHold = true
	result.QueueDepth = depth + 1
	result.Position = depth + 1
	result.HoldMusicURL = fmt.Sprintf("http://music.service/queue/%s", queueName)

	re.logger.Info("No agent available - caller must hold", zap.String("queue", queueName), zap.Int("depth", depth))
	return result, nil
}

// FindAvailableAgent returns first available agent for a queue
func (re *RoutingEngine) FindAvailableAgent(ctx context.Context, queue string) (*mongodb.Agent, error) {
	agents, err := re.ds.GetAgentsByQueue(ctx, queue)
	if err != nil {
		return nil, err
	}

	for i := range agents {
		if agents[i].Status == "Available" {
			return &agents[i], nil
		}
	}

	return nil, nil
}
