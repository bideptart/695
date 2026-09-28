package datastore

import (
	"database/sql"
)

type DS interface {
	UserLookup(string, string) (UserInfo, bool)
	UserLookupByAccountCode(string, string) (UserInfo, bool)
	UserLookupByCompanyUuid(string) (UserInfo, bool)
	GroupLookup(string, string) (Group, bool)
	IvrsLookup(string, string) (IVR, bool)
	AIReceptionistLookup(string, string) (AIReceptionist, bool)
	// GetDbInfo(string) (DomainInfo, error)

	NumberLookup(string) (Number, bool)
	// NumberCreditLookup(string) (Number, bool)
	// RatesLookup(string, string, string) (Plan, bool)
	Close()
}

// QueueStore isolates queue resolution so it can use a dedicated backend
// independent of the primary datastore selected for the rest of the app.
type QueueStore interface {
	QueueLookup(string, string) (QueueInfoData, bool)
	ClientLookup(string, string) (ClientInfoData, bool)
}

type AIStore interface {
	AIReceptionistNewLookup(string, string) (AIReceptionist, bool)
}

type UserInfo struct {
	CallerID sql.NullString
	Exten    string
	Name     string
	// Domain       string
	Uuid         string
	CallCredit   float64
	FreeMins     int
	Status       string
	PlanUuid     sql.NullString
	CompanyUuid  sql.NullString
	SiteID       sql.NullString
	ClientID     sql.NullString
	UserSetting  UserSetting
	Media        Media
	CallSetting  CallSetting
	SocketStatus sql.NullString
}

type IVR struct {
	Exten   string
	Uuid    string
	Name    string
	Domain  string
	Setting UserSetting
}

type AIReceptionist struct {
	CompanyUuid       string
	Status            sql.NullString
	AgentUuid         string
	AgentName         string
	AgentType         string
	Language          string
	AgentVoice        string
	SiteUuid          string
	AIUserID          sql.NullString
	APIKey            sql.NullString
	ForwardCallAction ForwardCallAction
}

type CallSetting struct {
	ForwardCalls struct {
		Enabled bool   `json:"enabled"`
		Type    string `json:"type"`
		Name    string `json:"name"`
		Value   string `json:"value"`
	} `json:"forward_calls"`
	Dnd           bool `json:"dnd"`
	IncomingCalls struct {
		Enabled       bool            `json:"enabled"`
		Type          string          `json:"type"`
		DeviceOptions []DeviceOptions `json:"device_options"`
		FailOver      FailOver        `json:"failure_action"`
	} `json:"incoming_calls"`
	OutgoingCalls struct {
		Enabled bool   `json:"enabled"`
		RingOut bool   `json:"ring_out"`
		Region  string `json:"region"`
	} `json:"outgoing_calls"`
}

type DeviceOptions struct {
	Type    string `json:"type"`
	Status  bool   `json:"status"`
	Value   string `json:"value"`
	Name    string `json:"name,omitempty"`
	Timeout string `json:"timeout,omitempty"`
}

type UserSetting struct {
	Recording        Recording            `json:"recording"`         // ivr setting, user setting
	OperationalHours OperationalHours     `json:"operational_hours"` // ivr setting, user setting
	DisplayNumber    DisplayNumberSetting `json:"display_number"`    // ivr setting, user setting
	Media            Media                `json:"media"`             // ivr setting, user setting
	Transcription    bool                 `json:"transcription"`
	AiCallMonitoring bool                 `json:"ai_call_monitoring"`
}

type DisplayNumberSetting struct {
	Incoming struct {
		Label string `json:"label"`
		Value bool   `json:"value"`
	} `json:"incoming"`
	Masking struct {
		Type  string `json:"type"`
		Value string `json:"value"`
		Label string `json:"label"`
	} `json:"masking"`
	ShowNumberIfBlocked string `json:"show_number_if_blocked"`
}

type Number struct {
	Uuid              string
	Number            string
	Name              sql.NullString
	CompanyID         string
	UserID            sql.NullString
	SiteID            sql.NullString
	ClientID          sql.NullString
	Status            string
	Domain            string
	PlanUuid          string
	CallCredit        float32
	FreeMins          int
	AIUserID          sql.NullString
	APIKey            sql.NullString
	ForwardCallAction ForwardCallAction
}

type ForwardCallAction struct {
	CallAction CallAction `json:"call_handling"`
	Condition  CallAction `json:"condition"`
	Media      Media      `json:"media"`
	DataAgent  DataAgent  `json:"data_agent"`
}

type DataAgent struct {
	DataAgentUUID string `json:"data_agent_uuid"`
	// DetailsToCollect []string `json:"details_to_collect"`
}

type CallAction struct {
	OfficeHour       CallHandling         `json:"call_handling"`
	OperationalHours OperationalHours     `json:"operational_hours"`
	Recording        Recording            `json:"recording"`      // used by number -> Condition in common
	Strategy         string               `json:"ring_strategy"`  // used by group -> Action
	Media            Media                `json:"media"`          // used by number -> Condition in common, group
	DisplayNumber    DisplayNumberSetting `json:"display_number"` // used by number -> Condition in common
	OfficeHourAction FailOver             `json:"business_hours"` // used by number -> call_handling in common
	Transcription    bool                 `json:"transcription"`
	AiCallMonitoring bool                 `json:"ai_call_monitoring"`
}

type OperationalHours struct {
	Type            string      `json:"type"`
	OfficeHour      interface{} `json:"value,omitempty"`
	Holiday         []Holiday   `json:"holidays"`
	Regional        Regional    `json:"regional"`
	AfterHourAction FailOver    `json:"closed_hour_action"`
	HolidayAction   FailOver    `json:"holidays_action"`
}

// GetOfficeHour safely extracts OfficeHour from the OfficeHour interface{} field
func (oh *OperationalHours) GetOfficeHour() *OfficeHour {
	if oh.OfficeHour == nil {
		return nil
	}

	// Handle empty string case (24 hours)
	if str, ok := oh.OfficeHour.(string); ok && str == "" {
		return nil
	}

	// Handle direct OfficeHour struct case
	if officeHour, ok := oh.OfficeHour.(OfficeHour); ok {
		return &officeHour
	}

	// Handle pointer to OfficeHour case
	if officeHour, ok := oh.OfficeHour.(*OfficeHour); ok {
		return officeHour
	}

	// Handle map case - use more efficient type assertion
	if valueMap, ok := oh.OfficeHour.(map[string]interface{}); ok {
		return oh.convertMapToOfficeHour(valueMap)
	}

	return nil
}

// convertMapToOfficeHour efficiently converts a map to OfficeHour struct
func (oh *OperationalHours) convertMapToOfficeHour(valueMap map[string]interface{}) *OfficeHour {
	officeHour := &OfficeHour{}

	days := map[string]*DaySchedule{
		"monday":    &officeHour.Monday,
		"tuesday":   &officeHour.Tuesday,
		"wednesday": &officeHour.Wednesday,
		"thursday":  &officeHour.Thursday,
		"friday":    &officeHour.Friday,
		"saturday":  &officeHour.Saturday,
		"sunday":    &officeHour.Sunday,
	}

	for dayName, daySchedule := range days {
		if dayData, exists := valueMap[dayName]; exists {
			if dayMap, ok := dayData.(map[string]interface{}); ok {
				if start, ok := dayMap["start"].(string); ok {
					daySchedule.Start = start
				}
				if end, ok := dayMap["end"].(string); ok {
					daySchedule.End = end
				}
				if open, ok := dayMap["open"].(bool); ok {
					daySchedule.Open = open
				}
			}
		}
	}

	return officeHour
}

type Regional struct {
	Timezone struct {
		Value string `json:"value"`
	} `json:"timezone"`
}

// MediaOption represents a reusable media configuration
type MediaOption struct {
	Enabled bool   `json:"enabled"`
	Value   string `json:"value"`
	Label   string `json:"label"`
}

type Media struct {
	Welcome          MediaOption `json:"welcome"`
	Hold             MediaOption `json:"hold"`
	Voicemail        MediaOption `json:"voicemail"`
	Exit             MediaOption `json:"exit"`
	Invalid          MediaOption `json:"invalid"`
	Menu             MediaOption `json:"menu"`
	Waiting          MediaOption `json:"waiting"`
	NoAgentAvailable MediaOption `json:"no_agent_available"`
	AllAgentBusy     MediaOption `json:"all_agent_busy"`
}

type CallHandling struct {
	Timeout int      `json:"timeout"`
	Action  FailOver `json:"failover"`
}

// Recording mirrors your “on_demand” and “automatic” blocks.
type Recording struct {
	OnDemand  OnDemandRecording `json:"on_demand"`
	Automatic AutoRecording     `json:"automatic"`
}

type OnDemandRecording struct {
	Enabled      bool   `json:"enabled"`
	RecordingOn  string `json:"recording_on"`
	RecordingOff string `json:"recording_off"`
}

type AutoRecording struct {
	Enabled     bool   `json:"enabled"`
	Label       string `json:"label"`
	Value       string `json:"value"`
	RecordingOn string `json:"recording_on"`
}

type SIPUser struct {
	OwnerID      int64
	Exten        string
	CallerName   string
	CallerID     string
	Domain       string
	MobileNumber string
	Timeout      int64
	CallRecord   bool
	HoldMusic    string
	CallTimeout  int64
	UniqueCode   string
	Mailbox      string
	VMpassword   string
	VMenabled    bool
	DNDenabled   bool
	CFenabled    bool
	TimeZone     string
	DialString   string
	WebRTC       bool
}

type DomainInfo struct {
	Domain string
	DbName string
}

type Group struct {
	Uuid       string
	Name       string
	Exten      sql.NullString
	UserUuid   string
	Members    []Members
	CallAction CallAction
}

type Members struct {
	Value string `json:"value"`
}

type IsUserBusy struct {
	Type  string `json:"type"`
	Value string `json:"value"`
}

type FailOver struct {
	Type        string           `json:"type"`
	Value       string           `json:"value"`
	Label       string           `json:"label"`
	Name        string           `json:"name"`
	AIForwardTo AIForwardToAgent `json:"ai_forward_to"`
}

type AIForwardToAgent struct {
	Type  string `json:"type"`
	Value string `json:"value"`
	Label string `json:"label"`
	Name  string `json:"name"`
}

// DaySchedule represents a single day's operating hours
type DaySchedule struct {
	Start string `json:"start"`
	End   string `json:"end"`
	Open  bool   `json:"open"`
}

type OfficeHour struct {
	Monday    DaySchedule `json:"monday"`
	Tuesday   DaySchedule `json:"tuesday"`
	Wednesday DaySchedule `json:"wednesday"`
	Thursday  DaySchedule `json:"thursday"`
	Friday    DaySchedule `json:"friday"`
	Saturday  DaySchedule `json:"saturday"`
	Sunday    DaySchedule `json:"sunday"`
}

// GetDaySchedule returns the schedule for a given day (0=Sunday, 1=Monday, etc.)
func (oh *OfficeHour) GetDaySchedule(day int) *DaySchedule {
	days := []*DaySchedule{
		&oh.Sunday, &oh.Monday, &oh.Tuesday, &oh.Wednesday,
		&oh.Thursday, &oh.Friday, &oh.Saturday,
	}
	if day >= 0 && day < len(days) {
		return days[day]
	}
	return nil
}

type Holiday struct {
	To    string `json:"to"`
	From  string `json:"from"`
	Type  string `json:"type"`
	Value string `json:"value"`
	Name  string `json:"name"`
}

type XML struct {
	Context    string
	Extension  string
	Domain     string
	Extensions []ExtensionXML
	Conditions []ConditionXML
	Actions    []ActionXML
}

type ExtensionXML struct {
	Name       string
	Conditions []ConditionXML
}

type ConditionXML struct {
	Field      string
	Expression string
	Actions    []ActionXML
}

type ActionXML struct {
	Application string
	Data        string
}

type Plan struct {
	Uuid string `json:"uuid"`
	// CampaignRateCard string `json:"campaign_ratecard_uuid"`
	OutRateCard string `json:"outbound_ratecard_uuid"`
	// AllowedCountries     string     `json:"allowed_countries"`
	// CallDuration         string     `json:"call_duration"`
	// CallDurationUsed     string     `json:"call_duration_used"`
	Amount               float64    `json:"amount"`
	Credit               float64    `json:"credit"`
	AllowedCountriesFlag bool       `json:"allowed_countries_flag"`
	Minutes              int32      `json:"minutes"`
	RateCard             RateCard   `json:"rate_card"`
	Carriers             []Carriers `json:"call_carriers_uuid"`
}

type Carriers struct {
	Uuid             string   `json:"key"`
	SellRateCard     string   `json:"ratecard_uuid"`
	Codecs           string   `json:"allow_codecs"`
	IP               string   `json:"host_ip_outbound"`
	CallLimit        string   `json:"calllimit"`
	AddPrefix        string   `json:"add_prefix"`
	AllowedCountries string   `json:"allowed_countries"`
	RemovePrefix     string   `json:"remove_prefix"`
	RateCard         RateCard `json:"rate_card"`
}

type RateCard struct {
	Uuid             string  `json:"uuid"`
	RateID           string  `json:"rate_id"`
	Prefix           string  `json:"prefix"`
	Destination      string  `json:"destination"`
	Status           string  `json:"status"`
	Rate             float64 `json:"rate"`
	BillingBlock     string  `json:"billingblock"`
	ProgressiveBlock string  `json:"progressiveblock"`
	Alpha2Code       string  `json:"alpha2code"`
}

type DialplanParams struct {
	Uuid                    string
	Context                 string
	Domain                  string
	DID                     string
	Accountcode             string
	CompanyUuid             string
	User                    string
	DestinationNumber       string
	DialPrefix              string
	ChannelID               string
	PlanUuid                string
	ForwardType             string
	ForwardValue            string
	ForwardName             string
	BillingOwnerUUID        string
	BillingLegRole          string
	BillingSegment          string
	Billable                string
	BusinessDestination     string
	DisplayDestination      string
	OutboundRowOwner        string
	TransferHistory         string
	TransferSource          string
	CallReceived            string
	OriginatingLegUUID      string
	VoicemailGreeting       string
	HoldMusic               string
	Credit                  string
	Timeout                 string
	OriginalCallerNumber    string
	EffectiveCallerIDNumber string
	CallerIDFromPortal      bool
	AutoRecord              string
	DynamicRecord           string
	// ai
	AiAgentId   string
	AiKey       string
	AiSessionId string
	// campaign
	// ContactUuid        string
	// CampaignType       string
	// CampaignUuid       string
	// CampaignNumberUuid string
}

type Response struct {
	Message string `json:"message"`
	Plan    Plan   `json:"plan"`
}

type ClientInfoData struct {
	Uuid           string
	CompanyUuid    string
	Domain         string
	Exten          string
	Name           string
	ClientSettings QueueSettings
}

type QueueInfoData struct {
	Uuid          string
	CompanyUuid   string
	Domain        string
	Exten         string
	Name          string
	QueueSettings QueueSettings
}

type AfterWaitSetting struct { // after_max_wait_time
	Type  string `json:"key"`
	Value string `json:"value"`
	Label string `json:"label"`
	Name  string `json:"name"`
}

// QueueSettings represents the JSON structure for queue settings
type QueueSettings struct {
	Media           Media     `json:"media"`
	Recording       Recording `json:"recording"`
	RoutingStrategy string    `json:"routing_strategy"`
	Skills          []string  `json:"skills"`
	RingStrategy    struct {
		Value       string `json:"value"`
		MaxWaitTime struct {
			Callers          int      `json:"callers"`
			QueueTimeout     string   `json:"queue_timeout"`
			AfterMaxWaitTime FailOver `json:"after_max_wait_time"`
		} `json:"max_wait_time"`
		LeaveRoomIfNoAgent bool `json:"leave_room_if_no_agent"`
	} `json:"ring_strategy"`
	DisplayNumber     DisplayNumberSetting `json:"display_number"`
	OperationalHours  OperationalHours     `json:"operational_hours"`
	WrapUpTime        int                  `json:"wrapup_time"`
	MemberRingTimeout int                  `json:"member_ring_timeout"`
	NoAgentTimeout    int                  `json:"no_agent_timeout"`
	Transcription     bool                 `json:"transcription"`
	AiCallMonitoring  bool                 `json:"ai_call_monitoring"`
}
