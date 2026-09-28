package datastore

type DS interface {
	PlanLookup(string, string) (Plan, bool)
	PlanViaCompanyLookup(string) (Plan, bool)
	CarrierLookup(string) (Carriers, bool)
	RatesLookup(string, string) (RateCard, bool)
	// Insert(p Plan) error
	// Delete(p Plan) error
	Close()
}

type Plan struct {
	Uuid string `json:"uuid"`
	// CampaignRateCard string `json:"campaign_ratecard_uuid"`
	OutRateCard          string     `json:"outbound_ratecard_uuid"`
	AllowedCountries     string     // `json:"allowed_countries"`
	CallDuration         int32      // `json:"call_duration"`
	CallDurationUsed     int32      // `json:"call_duration_used"`
	Credit               float64    `json:"credit"`
	Amount               float64    `json:"amount"`
	Minutes              int32      `json:"minutes"`
	AllowedCountriesFlag bool       `json:"allowed_countries_flag"`
	RateCard             RateCard   `json:"rate_card"`
	Carriers             []Carriers `json:"call_carriers_uuid"`
}

type Carriers struct {
	Uuid         string   `json:"value"`
	SellRateCard string   `json:"ratecard_uuid"`
	Codecs       string   `json:"allow_codecs"`
	IP           string   `json:"host_ip_outbound"`
	CallLimit    string   `json:"calllimit"`
	AddPrefix    string   `json:"add_prefix"`
	RemovePrefix string   `json:"remove_prefix"`
	RateCard     RateCard `json:"rate_card"`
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
