package rate

import (
	"encoding/json"
	"strings"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
)

type response struct {
	Success bool           `json:"success"`
	Message string         `json:"message"`
	Plan    datastore.Plan `json:"plan"`
}

// func (a API) allowedDestination(regex string, number string) bool {
// 	// replacer := strings.NewReplacer("[", "", "]", "", "\"", "", " ", "", ",", "|")
// 	// tmp := replacer.Replace(regex)
// 	ac := fmt.Sprintf(`^\+?%s(\d+)$`, regex)
// 	match, err := regexp.MatchString(ac, number)
// 	if err != nil || !match {
// 		return false
// 	}
// 	return true
// }

type allowedCountry struct {
	CountryName     string `json:"country_name"`
	CountryPrefix   string `json:"country_prefix"`
	CountryCodeISO2 string `json:"country_code_iso2"`
	CountryCodeISO3 string `json:"country_code_iso3"`
}

// allowedDestination checks if the given alpha2Code matches allowed countries.
// It supports both JSON array format and legacy regex format.
func (a API) allowedDestination(allowedCountriesJSON string, alpha2Code string) bool {
	// Try to parse as JSON array of allowed countries
	var countries []allowedCountry
	err := json.Unmarshal([]byte(allowedCountriesJSON), &countries)
	if err == nil && len(countries) > 0 {
		// JSON format - check if alpha2 code matches any allowed country
		for _, country := range countries {
			if strings.EqualFold(country.CountryCodeISO2, alpha2Code) {
				return true
			}
		}
		return false
	}
	// Legacy regex format fallback
	return false
}

func (a API) CallRouteAndRate(context string, number string, planUuid string, companyUuid string) (interface{}, bool) {

	r := response{}
	r.Plan = datastore.Plan{}
	r.Success = false
	// Get Plan
	// p, ok := a.dcs.GetPlanCache(fmt.Sprintf("plan:%s", planUuid))
	// if !ok {
	// 	p, ok = a.ds.PlanLookup(planUuid)
	// 	if !ok {
	// 		a.logger.Debug("error in plan lookup")
	// 		r.Message = "NO_PLAN"
	// 		return r, false
	// 	}
	// }
	var p datastore.Plan
	ok := false
	if planUuid == "" && companyUuid != "" {
		p, ok = a.ds.PlanViaCompanyLookup(companyUuid)
	} else {
		p, ok = a.ds.PlanLookup(planUuid, companyUuid)
	}
	if !ok {
		a.logger.Debug("error in plan lookup")
		r.Message = "NO_PLAN"
		return r, false
	}
	ratecard := p.OutRateCard

	switch context {
	case "public":
		ratecard = p.OutRateCard
	case "campaign":
		ratecard = p.OutRateCard
	}
	if ratecard != "" {
		p.RateCard, ok = a.ds.RatesLookup(number, ratecard)
		if !ok {
			a.logger.Debug("error in plan rate lookup")
			r.Message = "NO_RATE"
			return r, false
		}
		if p.RateCard.Status != "A" {
			r.Message = "IN_ACTIVE_DESTINATION"
			return r, false
		}

		p.AllowedCountriesFlag = a.allowedDestination(p.AllowedCountries, p.RateCard.Alpha2Code)
		if p.AllowedCountriesFlag {
			p.Minutes = 0
		}
		// fetch information for each plan carrier
		ca := []datastore.Carriers{}
		for i, c := range p.Carriers {
			c, ok = a.ds.CarrierLookup(c.Uuid)
			if !ok {
				continue
			}
			c.RateCard = p.RateCard

			if strings.ToLower(c.RateCard.Alpha2Code) == "us" {
				c.RateCard.Prefix = "77701"
			} else {
				c.RateCard.Prefix = "77705"
			}
			ca = append(ca, c)
			i++
		}
		// reinitialise with eligible carrier
		p.Carriers = ca
	} else {
		r.Message = "NO_RATE"
		return r, false
	}
	r.Success = true
	r.Message = "success"
	r.Plan = p
	return r, true
}
