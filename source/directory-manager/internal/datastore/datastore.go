package datastore

import "time"

type DS interface {
	UserLookup(user string, domain string) (SIPUser, bool)
	UserGroupLookup(user string, domain string) ([]SIPUser, bool)
	Close()
}

type Office struct {
	ID                 int64
	OfficeID           int64
	DID                string
	CIDName            string
	SIPTrunk           string
	Timezone           time.Location
	RecordCall         bool
	PlayRecordingAlert bool
	Domain             string
	CallTimeout        int64
}

type Group struct {
	GroupExten string
	Domain     string
	Member     []SIPUser
}

type GroupResponse struct {
	ResponseCode bool  `json:"success"`
	ResponseData Group `json:"data"`
}

type SIPUser struct {
	OwnerID      string
	Exten        string `json:"extension"`
	CallerName   string `json:"name"`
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

type XML struct {
	Context   string
	Extension string
	Domain    string
	Actions   []ActionXML
}

type ActionXML struct {
	Application string
	Data        string
}
