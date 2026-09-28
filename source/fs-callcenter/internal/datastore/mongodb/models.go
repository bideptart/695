package mongodb

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// Member represents a waiting/active caller in a queue
type Member struct {
	ID               primitive.ObjectID `bson:"_id,omitempty" json:"_id,omitempty"`
	UUID             string             `bson:"uuid" json:"uuid"`
	SessionUUID      string             `bson:"session_uuid" json:"session_uuid"`
	QueueUUID        primitive.ObjectID `bson:"queue_uuid" json:"queue_uuid"`
	Queue            string             `bson:"queue" json:"queue"`
	IsVIP            bool               `bson:"is_vip,omitempty" json:"is_vip,omitempty"`
	CallerName       string             `bson:"caller_name" json:"caller_name"`
	CallerNumber     string             `bson:"caller_number" json:"caller_number"`
	CallerUniqueID   string             `bson:"caller_unique_id" json:"caller_unique_id"`
	Status           string             `bson:"status" json:"status"`
	JoinedAt         time.Time          `bson:"joined_at" json:"joined_at"`
	LeftAt           *time.Time         `bson:"left_at,omitempty" json:"left_at,omitempty"`
	OfferedAgent     string             `bson:"offered_agent,omitempty" json:"offered_agent,omitempty"`
	OfferedAgents    []string           `bson:"offered_agents,omitempty" json:"offered_agents,omitempty"`
	OfferedAt        *time.Time         `bson:"offered_at,omitempty" json:"offered_at,omitempty"`
	AgentName        string             `bson:"agent_name,omitempty" json:"agent_name,omitempty"`
	AgentExtension   string             `bson:"agent_extension,omitempty" json:"agent_extension,omitempty"`
	AnsweredAt       *time.Time         `bson:"answered_at,omitempty" json:"answered_at,omitempty"`
	BridgeUUID       string             `bson:"bridge_uuid,omitempty" json:"bridge_uuid,omitempty"`
	ChannelUUID      string             `bson:"channel_uuid,omitempty" json:"channel_uuid,omitempty"`
	SIPCallID        string             `bson:"sip_call_id,omitempty" json:"sip_call_id,omitempty"`
	HangupCause      string             `bson:"hangup_cause,omitempty" json:"hangup_cause,omitempty"`
	AbandonedCause   string             `bson:"abandoned_cause,omitempty" json:"abandoned_cause,omitempty"`
	CompletedAt      *time.Time         `bson:"completed_at,omitempty" json:"completed_at,omitempty"`
	CompletionCause  string             `bson:"completion_cause,omitempty" json:"completion_cause,omitempty"`
	WaitTimeSeconds  int                `bson:"wait_time_seconds" json:"wait_time_seconds"`
	TalkTimeSeconds  int                `bson:"talk_time_seconds" json:"talk_time_seconds"`
	PositionInQueue  int                `bson:"position_in_queue" json:"position_in_queue"`
	QueueDepthAtJoin int                `bson:"queue_depth_at_join" json:"queue_depth_at_join"`
	RecordingURL     string             `bson:"recording_url,omitempty" json:"recording_url,omitempty"`
	CompanyUUID      primitive.ObjectID `bson:"company_uuid" json:"company_uuid"`
	CreatedAt        time.Time          `bson:"created_at" json:"created_at"`
	UpdatedAt        time.Time          `bson:"updated_at" json:"updated_at"`
}

// UserDetail represents user information linked to an agent
type UserDetail struct {
	FirstName string   `bson:"first_name" json:"first_name"`
	LastName  string   `bson:"last_name" json:"last_name"`
	Name      string   `bson:"name" json:"name"`
	Extension string   `bson:"extension" json:"extension"`
	Timeout   string   `bson:"timeout" json:"timeout"`
	Profile   string   `bson:"profile" json:"profile"`
	Role      string   `bson:"role" json:"role"`
	UserUUID  string   `bson:"user_uuid" json:"user_uuid"`
	Skills    []string `bson:"skills,omitempty" json:"skills,omitempty"`
}

// Agent represents an agent
type Agent struct {
	ID                 primitive.ObjectID `bson:"_id,omitempty" json:"_id,omitempty"`
	InstanceID         string             `bson:"instance_id" json:"instance_id"`
	QueueUUID          primitive.ObjectID `bson:"queue_uuid" json:"queue_uuid"`
	Name               string             `bson:"name" json:"name"`
	UserDetail         UserDetail         `bson:"user_detail,omitempty" json:"user_detail,omitempty"`
	Type               string             `bson:"type" json:"type"`
	Contact            string             `bson:"contact" json:"contact"`
	Status             string             `bson:"status" json:"status"`
	State              string             `bson:"state" json:"state"`
	MaxNoAnswer        int                `bson:"max_no_answer" json:"max_no_answer"`
	WrapUpTime         int                `bson:"wrap_up_time" json:"wrap_up_time"`
	RejectDelayTime    int                `bson:"reject_delay_time" json:"reject_delay_time"`
	BusyDelayTime      int                `bson:"busy_delay_time" json:"busy_delay_time"`
	NoAnswerDelayTime  int                `bson:"no_answer_delay_time" json:"no_answer_delay_time"`
	LastBridgeStart    int64              `bson:"last_bridge_start" json:"last_bridge_start"`
	LastBridgeEnd      int64              `bson:"last_bridge_end" json:"last_bridge_end"`
	LastOfferedCall    int64              `bson:"last_offered_call" json:"last_offered_call"`
	LastStatusChange   int64              `bson:"last_status_change" json:"last_status_change"`
	NoAnswerCount      int                `bson:"no_answer_count" json:"no_answer_count"`
	CallsAnswered      int                `bson:"calls_answered" json:"calls_answered"`
	TalkTime           int64              `bson:"talk_time" json:"talk_time"`
	ReadyTime          int64              `bson:"ready_time" json:"ready_time"`
	ExternalCallsCount int                `bson:"external_calls_count" json:"external_calls_count"`
	// Call statistics for routing strategies
	TotalCalls      int        `bson:"total_calls" json:"total_calls"`                           // Total calls handled
	TotalTalkTime   int64      `bson:"total_talk_time" json:"total_talk_time"`                   // Total talk time in seconds
	LastIdleTime    time.Time  `bson:"last_idle_time" json:"last_idle_time"`                     // Last time agent went idle
	TotalCallsToday int        `bson:"total_calls_today" json:"total_calls_today"`               // Calls handled today
	LastCallTime    time.Time  `bson:"last_call_time,omitempty" json:"last_call_time,omitempty"` // When last call was answered
	WrapUpStartTime int64      `bson:"wrap_up_start_time" json:"wrap_up_start_time"`             // Unix timestamp when wrap-up started
	WrapUpEndTime   int64      `bson:"wrap_up_end_time" json:"wrap_up_end_time"`                 // Unix timestamp when wrap-up will/did end
	OfferCallUUID   string     `bson:"offer_call_uuid,omitempty" json:"offer_call_uuid,omitempty"`
	OfferReservedAt *time.Time `bson:"offer_reserved_at,omitempty" json:"offer_reserved_at,omitempty"`
	OfferExpiresAt  *time.Time `bson:"offer_expires_at,omitempty" json:"offer_expires_at,omitempty"`
	CreatedAt       time.Time  `bson:"created_at" json:"created_at"`
	UpdatedAt       time.Time  `bson:"updated_at" json:"updated_at"`
}

// Queue represents a queue
type Queue struct {
	ID          primitive.ObjectID `bson:"_id,omitempty" json:"_id,omitempty"`
	UUID        string             `bson:"uuid" json:"uuid"`
	Name        string             `bson:"name" json:"name"`
	Extension   string             `bson:"extension" json:"extension"`
	Domain      string             `bson:"domain" json:"domain"`
	CompanyUUID primitive.ObjectID `bson:"company_uuid" json:"company_uuid"`
	CreatedAt   time.Time          `bson:"created_at" json:"created_at"`
	UpdatedAt   time.Time          `bson:"updated_at" json:"updated_at"`
}

// MemberStats represents queue statistics
type MemberStats struct {
	TotalWaiting    int     `json:"total_waiting"`
	TotalInQueue    int     `json:"total_in_queue"`
	AverageWaitTime float64 `json:"average_wait_time_seconds"`
	LongestWaitTime int     `json:"longest_wait_time_seconds"`
	TotalAbandoned  int     `json:"total_abandoned"`
	AbandonmentRate float64 `json:"abandonment_rate_percent"`
}

type AttemptedAgent struct {
	Name      string `bson:"name,omitempty" json:"name,omitempty"`
	Extension string `bson:"extension,omitempty" json:"extension,omitempty"`
}

// LiveCall represents an active or completed call in the system
type LiveCall struct {
	ID                    primitive.ObjectID `bson:"_id,omitempty" json:"_id,omitempty"`
	CallUUID              string             `bson:"call_uuid" json:"call_uuid"`
	BLegUUID              string             `bson:"b_leg_uuid,omitempty" json:"b_leg_uuid,omitempty"`
	ChannelUUID           string             `bson:"channel_uuid,omitempty" json:"channel_uuid,omitempty"`
	SIPCallID             string             `bson:"sip_call_id,omitempty" json:"sip_call_id,omitempty"`
	BridgeUUID            string             `bson:"bridge_uuid,omitempty" json:"bridge_uuid,omitempty"`
	QueueUUID             primitive.ObjectID `bson:"queue_uuid,omitempty" json:"queue_uuid,omitempty"`
	CallerNumber          string             `bson:"caller_number" json:"caller_number"`
	CallerName            string             `bson:"caller_name,omitempty" json:"caller_name,omitempty"`
	CalledNumber          string             `bson:"called_number,omitempty" json:"called_number,omitempty"`
	From                  *CallParty         `bson:"from,omitempty" json:"from,omitempty"`
	To                    *CallParty         `bson:"to,omitempty" json:"to,omitempty"`
	AgentID               string             `bson:"agent_id,omitempty" json:"agent_id,omitempty"`
	AgentName             string             `bson:"agent_name,omitempty" json:"agent_name,omitempty"`
	AgentExtension        string             `bson:"agent_extension,omitempty" json:"agent_extension,omitempty"` // Agent SIP extension (e.g., 1000)
	AgentStatus           string             `bson:"agent_status,omitempty" json:"agent_status,omitempty"`       // Ringing | Answered | On Hold | No Answer | Cancelled
	AIAgentStatus         string             `bson:"ai_agent_status,omitempty" json:"ai_agent_status,omitempty"`
	Sentiment             string             `bson:"sentiment,omitempty" json:"sentiment,omitempty"`
	SentimentScores       map[string]float64 `bson:"sentiment_scores,omitempty" json:"sentiment_scores,omitempty"`
	Intent                string             `bson:"intent,omitempty" json:"intent,omitempty"`
	IntentConfidence      *float64           `bson:"intent_confidence,omitempty" json:"intent_confidence,omitempty"`
	ContextPath           []string           `bson:"context_path,omitempty" json:"context_path,omitempty"`                 // Array of context path
	CurrentContext        string             `bson:"current_context,omitempty" json:"current_context,omitempty"`           // Current context
	Direction             string             `bson:"direction,omitempty" json:"direction,omitempty"`                       // inbound | outbound | local
	CallDialed            bool               `bson:"call_dialed,omitempty" json:"call_dialed,omitempty"`                   // true for outbound/local dialed calls
	CallType              string             `bson:"call_type,omitempty" json:"call_type,omitempty"`                       // queue | direct | campaign | outbound
	IsVIP                 bool               `bson:"is_vip,omitempty" json:"is_vip,omitempty"`                             // VIP callers get queue priority
	ForwardType           string             `bson:"forward_type,omitempty" json:"forward_type,omitempty"`                 // raw forward_type value from channel variable
	ForwardValue          string             `bson:"forward_value,omitempty" json:"forward_value,omitempty"`               // queue UUID, campaign UUID, etc.
	ForwardName           string             `bson:"forward_name,omitempty" json:"forward_name,omitempty"`                 // display/routing name paired with forward_value
	DidNumber             string             `bson:"did_number,omitempty" json:"did_number,omitempty"`                     // DID the caller dialled
	CampaignType          string             `bson:"campaign_type,omitempty" json:"campaign_type,omitempty"`               // Campaign mode/type from SIP headers
	CampaignName          string             `bson:"campaign_name,omitempty" json:"campaign_name,omitempty"`               // Campaign display name from SIP headers
	CampaignUUID          string             `bson:"campaign_uuid,omitempty" json:"campaign_uuid,omitempty"`               // Campaign UUID from SIP headers/routing
	CampaignNumberUUID    string             `bson:"campaign_number_uuid,omitempty" json:"campaign_number_uuid,omitempty"` // Campaign number UUID from SIP headers
	AnsweredBy            string             `bson:"answered_by,omitempty" json:"answered_by,omitempty"`                   // agent extension that answered
	Domain                string             `bson:"domain,omitempty" json:"domain,omitempty"`                             // SIP domain
	ContactUUID           string             `bson:"contact_uuid,omitempty" json:"contact_uuid,omitempty"`                 // CRM contact UUID
	ContactName           string             `bson:"contact_name,omitempty" json:"contact_name,omitempty"`                 // CRM contact display name
	AttemptedAgent        []AttemptedAgent   `bson:"attempted_agent,omitempty" json:"attempted_agent,omitempty"`
	WrapUpStartTime       int64              `bson:"wrap_up_start_time,omitempty" json:"wrap_up_start_time,omitempty"`
	WrapUpEndTime         int64              `bson:"wrap_up_end_time,omitempty" json:"wrap_up_end_time,omitempty"`
	ConferenceMembers     []ConferenceMember `bson:"conference_members,omitempty" json:"conference_members,omitempty"`
	ConferenceMemberCount int                `bson:"conference_member_count,omitempty" json:"conference_member_count,omitempty"`
	ConferenceID          string             `bson:"conference_id,omitempty" json:"conference_id,omitempty"`
	Status                string             `bson:"status" json:"status"` // created | ringing | answered | bridged | on_hold | hangup
	StartedAt             time.Time          `bson:"started_at" json:"started_at"`
	RingingAt             *time.Time         `bson:"ringing_at,omitempty" json:"ringing_at,omitempty"`
	AnsweredAt            *time.Time         `bson:"answered_at,omitempty" json:"answered_at,omitempty"` // Time call was answered (MOH/welcome started)
	BridgedAt             *time.Time         `bson:"bridged_at,omitempty" json:"bridged_at,omitempty"`   // Time call was bridged to agent
	EndedAt               *time.Time         `bson:"ended_at,omitempty" json:"ended_at,omitempty"`
	WaitTimeSec           int                `bson:"wait_time_sec" json:"wait_time_sec"`
	TalkTimeSec           int                `bson:"talk_time_sec" json:"talk_time_sec"`
	Cause                 string             `bson:"cause,omitempty" json:"cause,omitempty"`               // completed, abandoned, timeout
	HangupCause           string             `bson:"hangup_cause,omitempty" json:"hangup_cause,omitempty"` // SUCCESS, NORMAL_CLEARING, etc
	CompanyUUID           primitive.ObjectID `bson:"company_uuid" json:"company_uuid"`
	CreatedAt             time.Time          `bson:"created_at" json:"created_at"`
	UpdatedAt             time.Time          `bson:"updated_at" json:"updated_at"`
}

type CallParty struct {
	Name   string `bson:"name,omitempty" json:"name,omitempty"`
	Number string `bson:"number,omitempty" json:"number,omitempty"`
}

type ConferenceMember struct {
	Name   string     `bson:"name" json:"name"`
	Number string     `bson:"number" json:"number"`
	Joined *time.Time `bson:"joined,omitempty" json:"joined,omitempty"`
	Left   *time.Time `bson:"left,omitempty" json:"left,omitempty"`
}
