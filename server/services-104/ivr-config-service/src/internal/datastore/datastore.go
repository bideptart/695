package datastore

import "time"

type DS interface {
	IvrsLookup(string, string) (IVR, bool)
	CallCenterLookup(string, string) (CallcenterData, bool)
	CallCenterLookupAll() ([]CallcenterData, bool)
	Close()
}

type IVR struct {
	Exten             string `db:"extension" json:"extension"`
	Uuid              string `db:"uuid" json:"uuid"`
	Name              string
	UserUuid          string `db:"created_by"`
	ExtensionCalling  bool   `db:"direct_extension_call" json:"direct_extension_call"`
	ConfirmMacro      string `json:"confirm_macro"`
	ConfirmKey        string `json:"confirm_key"`
	ConfirmAttempts   string `json:"confirm_attempts"`
	Timeout           string `json:"timeout"`
	InterDigitTimeout string `db:"inter_digit_timeout" json:"inter_digit_timeout"`
	DigitLen          string `db:"digits" json:"digits"`
	MaxFailures       int16  `db:"max_failures" json:"max_failures"`
	MaxTimeouts       int16  `db:"max_timeouts" json:"max_timeouts"`
	MaxFailureExec    string `json:"max_failure_exec"`
	MaxTimeoutExec    string `json:"max_timeout_exec"`
	GenericKeys       GenericKeys
	Options           []Options `db:"ivr_actions" json:"ivr_actions"`
	IVRMenuOptions    []IVRMenuOptions
	Setting           Setting

	// What the ivr.conf template renders. Filled by the IVR builder from
	// Setting.Media once each prompt has been resolved to a file the switch
	// can open (or to a stock prompt when it cannot).
	//   GreetLong    first pass: welcome (if any) then the menu prompt
	//   GreetShort   every repeat: the menu prompt alone
	GreetLong    string
	GreetShort   string
	InvalidSound string
	ExitSound    string
}

type Setting struct {
	Media Media `json:"media"` // ivr setting
}

type Media struct {
	Welcome struct {
		Enabled bool   `json:"enabled"`
		Value   string `json:"value"`
		Label   string `json:"label"`
	} `json:"welcome"`
	Exit struct {
		Enabled bool   `json:"enabled"`
		Value   string `json:"value"`
	} `json:"exit"`
	Invalid struct {
		Enabled bool   `json:"enabled"`
		Value   string `json:"value"`
	} `json:"invalid"`
	Menu struct {
		Enabled bool   `json:"enabled"`
		Value   string `json:"value"`
	} `json:"menu"`
	Hold struct {
		Label   string `json:"label"`
		Value   string `json:"value"`
		Enabled bool   `json:"enabled"`
	} `json:"hold"`
	Waiting struct {
		Label   string `json:"label"`
		Value   string `json:"value"`
		Enabled bool   `json:"enabled"`
	} `json:"waiting"`
	RingTone struct {
		Label   string `json:"label"`
		Value   string `json:"value"`
		Enabled bool   `json:"enabled"`
	} `json:"ring_tone"`
	AllAgentBusy struct {
		Label   string `json:"label"`
		Value   string `json:"value"`
		Enabled bool   `json:"enabled"`
	} `json:"all_agent_busy"`
	NoAgentAvailable struct {
		Label   string `json:"label"`
		Value   string `json:"value"`
		Enabled bool   `json:"enabled"`
	} `json:"no_agent_available"`
}

type Options struct {
	Value string `json:"value"`
	Key   int    `json:"key"`
	Type  string `json:"type"`
	Name  string `json:"label"`
	// ReturnToMenu applies to an announcement key only. Unset - which is every
	// key saved before this existed - keeps the long-standing behaviour of
	// playing the recording and ending the call.
	ReturnToMenu bool `json:"return_to_menu"`
}

type GenericKeys struct {
	Enabled           bool   `json:"enabled"`
	KeyboardShortcuts string `json:"keyboard_shortcuts"`
	PressHash         string `json:"press_hash"`
	PressAsterisk     string `json:"press_asterisk"`
	TimeoutAction     struct {
		Status string `json:"status"`
		Type   string `json:"type"`
		Value  string `json:"value"`
		Name   string `json:"label"`
	} `json:"timeout_action"`
	FailureAction struct {
		Status string `json:"status"`
		Type   string `json:"type"`
		Value  string `json:"value"`
		Name   string `json:"label"`
	} `json:"failure_action"`
}

type IVRMenuOptions struct {
	Action string
	Digits int
	Param  string
}

type CallcenterQueue struct {
	Uuid                              string
	CompanyUuID                       string
	Exten                             string
	Domain                            string
	QueueStrategy                     string
	MohSound                          string
	TimeBaseScore                     string
	MaxWaitTime                       int64
	MaxWaitTimeWithNoAgent            int64
	MaxWaitTimeWithNoAgentTimeReached int64
	TierRulesApply                    bool
	TierRuleWaitSecond                int64
	TierRuleWaitMultiplyLevel         bool
	TierRuleNoAgentNoWait             bool
	DiscardAbandonedAfter             int64
	AbandonedResumeAllowed            bool
}

type Tier struct {
	ID            string    `bson:"_id" json:"_id"`
	Queue         string    `bson:"queue" json:"queue"`
	Agent         string    `bson:"agent" json:"agent"`
	State         string    `bson:"state" json:"state"`
	Level         int       `bson:"level" json:"level"`
	Position      int       `bson:"position" json:"position"`
	CreatedAt     time.Time `bson:"created_at" json:"created_at"`
	UpdatedAt     time.Time `bson:"updated_at" json:"updated_at"`
	Exten         string    // Agent extension
	Domain        string    // Agent domain
	QueueExten    string    // Queue extension
	QueueLevel    int       // Queue level
	QueuePosition int       // Queue position
}

type UserDetail struct {
	Name      string `bson:"name" json:"name"`
	Extension string `bson:"extension" json:"extension"`
	Email     string `bson:"email" json:"email"`
	Profile   string `bson:"profile" json:"profile"`
	Role      string `bson:"role" json:"role"`
	UserUuid  string `bson:"user_uuid" json:"user_uuid"`
}

type Agent struct {
	ID                 string     `bson:"_id" json:"_id"`
	InstanceID         string     `bson:"instance_id" json:"instance_id"`
	QueueUuid          string     `bson:"queue_uuid" json:"queue_uuid"`
	Name               string     `bson:"name" json:"name"`
	UserDetail         UserDetail `bson:"user_detail" json:"user_detail"`
	Type               string     `bson:"type" json:"type"`
	Contact            string     `bson:"contact" json:"contact"`
	Status             string     `bson:"status" json:"status"`
	State              string     `bson:"state" json:"state"`
	MaxNoAnswer        int        `bson:"max_no_answer" json:"max_no_answer"`
	WrapUpTime         int        `bson:"wrap_up_time" json:"wrap_up_time"`
	RejectDelayTime    int        `bson:"reject_delay_time" json:"reject_delay_time"`
	BusyDelayTime      int        `bson:"busy_delay_time" json:"busy_delay_time"`
	NoAnswerDelayTime  int        `bson:"no_answer_delay_time" json:"no_answer_delay_time"`
	LastBridgeStart    int64      `bson:"last_bridge_start" json:"last_bridge_start"`
	LastBridgeEnd      int64      `bson:"last_bridge_end" json:"last_bridge_end"`
	LastOfferedCall    int64      `bson:"last_offered_call" json:"last_offered_call"`
	LastStatusChange   int64      `bson:"last_status_change" json:"last_status_change"`
	NoAnswerCount      int        `bson:"no_answer_count" json:"no_answer_count"`
	CallsAnswered      int        `bson:"calls_answered" json:"calls_answered"`
	TalkTime           int64      `bson:"talk_time" json:"talk_time"`
	ReadyTime          int64      `bson:"ready_time" json:"ready_time"`
	ExternalCallsCount int        `bson:"external_calls_count" json:"external_calls_count"`
	CreatedAt          time.Time  `bson:"created_at" json:"created_at"`
	UpdatedAt          time.Time  `bson:"updated_at" json:"updated_at"`
	Exten              string     // Agent extension
	Domain             string     // Agent domain
	AgentQueueStatus   string     // Agent queue status
}

type CallcenterData struct {
	Queue  CallcenterQueue
	Tiers  []Tier
	Agents []Agent
}

type CallcenterConfig struct {
	AllQueues []CallcenterData
}

// TemplateData represents the data structure for rendering callcenter.conf XML
type TemplateData struct {
	Queue []CallcenterQueue
	Agent []Agent
	Tier  []Tier
}
