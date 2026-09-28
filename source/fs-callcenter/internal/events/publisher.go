package events

import (
	"encoding/json"
	"time"

	"github.com/nats-io/nats.go"
	"go.uber.org/zap"
)

// EventPublisher publishes callcenter events to NATS
type EventPublisher struct {
	nc     *nats.Conn
	logger *zap.Logger
}

// NewEventPublisher creates a new event publisher
func NewEventPublisher(nc *nats.Conn, logger *zap.Logger) *EventPublisher {
	return &EventPublisher{
		nc:     nc,
		logger: logger,
	}
}

// Event represents a generic callcenter event
type Event struct {
	Timestamp    string                 `json:"timestamp"`
	Type         string                 `json:"type"`
	Queue        string                 `json:"queue,omitempty"`
	MemberUUID   string                 `json:"member_uuid,omitempty"`
	AgentName    string                 `json:"agent_name,omitempty"`
	CallerNumber string                 `json:"caller_number,omitempty"`
	CallerName   string                 `json:"caller_name,omitempty"`
	Data         map[string]interface{} `json:"data,omitempty"`
}

// PublishMemberOffered publishes event when member is offered to agent(s)
func (ep *EventPublisher) PublishMemberOffered(queue, memberUUID, agentName string, strategy string) {
	event := Event{
		Timestamp:  time.Now().UTC().Format(time.RFC3339),
		Type:       "member-offered",
		Queue:      queue,
		MemberUUID: memberUUID,
		AgentName:  agentName,
		Data: map[string]interface{}{
			"strategy": strategy,
		},
	}
	ep.publish("callcenter.events", event)
}

// PublishMemberBridged publishes event when member is bridged to agent
func (ep *EventPublisher) PublishMemberBridged(queue, memberUUID, agentName, callerNumber, callerName string, duration int) {
	event := Event{
		Timestamp:    time.Now().UTC().Format(time.RFC3339),
		Type:         "member-bridged",
		Queue:        queue,
		MemberUUID:   memberUUID,
		AgentName:    agentName,
		CallerNumber: callerNumber,
		CallerName:   callerName,
		Data: map[string]interface{}{
			"duration_seconds": duration,
		},
	}
	ep.publish("callcenter.events", event)
}

// PublishBridgeFailed publishes event when bridge attempt fails
func (ep *EventPublisher) PublishBridgeFailed(queue, memberUUID, agentName string, cause string) {
	event := Event{
		Timestamp:  time.Now().UTC().Format(time.RFC3339),
		Type:       "bridge-failed",
		Queue:      queue,
		MemberUUID: memberUUID,
		AgentName:  agentName,
		Data: map[string]interface{}{
			"cause": cause,
		},
	}
	ep.publish("callcenter.events", event)
}

// PublishMemberCompleted publishes event when member call completes
func (ep *EventPublisher) PublishMemberCompleted(queue, memberUUID, agentName, callerNumber, callerName string, duration int, cause string) {
	event := Event{
		Timestamp:    time.Now().UTC().Format(time.RFC3339),
		Type:         "member-queue-end",
		Queue:        queue,
		MemberUUID:   memberUUID,
		AgentName:    agentName,
		CallerNumber: callerNumber,
		CallerName:   callerName,
		Data: map[string]interface{}{
			"cause":            "completed",
			"duration_seconds": duration,
			"hang_cause":       cause,
		},
	}
	ep.publish("callcenter.events", event)
}

// PublishMemberAbandoned publishes event when member abandons queue
func (ep *EventPublisher) PublishMemberAbandoned(queue, memberUUID, callerNumber, callerName string, waitTime int, cause string) {
	event := Event{
		Timestamp:    time.Now().UTC().Format(time.RFC3339),
		Type:         "member-queue-end",
		Queue:        queue,
		MemberUUID:   memberUUID,
		CallerNumber: callerNumber,
		CallerName:   callerName,
		Data: map[string]interface{}{
			"cause":         "abandoned",
			"wait_time_sec": waitTime,
			"abandon_cause": cause,
		},
	}
	ep.publish("callcenter.events", event)
}

// publish is the internal method that publishes events to NATS
func (ep *EventPublisher) publish(subject string, event Event) {
	data, err := json.Marshal(event)
	if err != nil {
		ep.logger.Error("Failed to marshal event", zap.Error(err), zap.String("type", event.Type))
		return
	}

	err = ep.nc.Publish(subject, data)
	if err != nil {
		ep.logger.Error("Failed to publish event", zap.Error(err), zap.String("type", event.Type), zap.String("subject", subject))
		return
	}

	ep.logger.Info("Published event", zap.String("type", event.Type), zap.String("subject", subject))
}
