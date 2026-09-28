package mysql

import (
	"database/sql"
	"encoding/json"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
	"go.uber.org/zap"
)

// func (d DS) convertArrayToString(ac []string) string {
// 	keys := make(map[string]bool)
// 	allowedCountries := []string{}
// 	for _, country := range ac {
// 		if _, exist := keys[country]; !exist {
// 			keys[country] = true
// 			allowedCountries = append(allowedCountries, country)
// 		}
// 	}
// 	return strings.Join(allowedCountries, "|")
// }

func (d DS) planLookup(planUuid string, companyUuid string) (datastore.Plan, error) {
	p := datastore.Plan{}
	q := `
	SELECT
		p.uuid,
		JSON_ARRAY(
			JSON_OBJECT(
				'label', 'Ucaas',
				'value', '60bde841-28fd-4356-b056-906e57d93ec8'
			)
		) AS service_types,
		p.outbound_ratecard_uuid,
		c.allow_country,
		c.call_duration,
		c.call_duration_used,
		c.credits,
		c.amount
	FROM plans AS p
	JOIN companies AS c
		ON c.plan_uuid = p.uuid
	WHERE p.uuid = ?
	  AND c.uuid = ?
`
	row := d.db.QueryRow(q, planUuid, companyUuid)
	carriers := sql.NullString{}
	allowedCountries := sql.NullString{}

	if err := row.Scan(&p.Uuid, &carriers, &p.OutRateCard, &allowedCountries, &p.CallDuration, &p.CallDurationUsed, &p.Credit, &p.Amount); err != nil {
		return p, err
	}

	// Parse carriers JSON array
	in := []byte(carriers.String)
	err := json.Unmarshal(in, &p.Carriers)
	if err != nil {
		return p, err
	}

	// Set allowed countries - this is a JSON array string with format:
	// [{"country_name": "...", "country_prefix": "...", "country_code_iso2": "...", "country_code_iso3": "..."}]
	p.AllowedCountries = allowedCountries.String

	return p, nil
}

func (d DS) planViaCompanyLookup(companyUuid string) (datastore.Plan, error) {
	p := datastore.Plan{}
	// q := fmt.Sprintf("SELECT p.uuid, JSON_ARRAY(
	//     JSON_OBJECT(
	//         'label', 'Ucaas',
	//         'value', '60bde841-28fd-4356-b056-906e57d93ec8'
	//     )
	// ), p.outbound_ratecard_uuid, c.allow_country, c.call_duration, c.call_duration_used, c.amount FROM plans AS p JOIN companies AS c ON c.plan_uuid = p.uuid WHERE c.uuid = '%s'", companyUuid)
	q := `
	SELECT
		p.uuid,
		JSON_ARRAY(
			JSON_OBJECT(
				'label', 'Ucaas',
				'value', '60bde841-28fd-4356-b056-906e57d93ec8'
			)
		) AS service_types,
		p.outbound_ratecard_uuid,
		c.allow_country,
		c.call_duration,
		c.call_duration_used,
		c.credits,
		c.amount
	FROM plans AS p
	JOIN companies AS c
		ON c.plan_uuid = p.uuid
	WHERE  c.uuid = ?
`

	row := d.db.QueryRow(q, companyUuid)
	// row := d.db.QueryRow(q)
	carriers := sql.NullString{}
	allowedCountries := sql.NullString{}

	if err := row.Scan(&p.Uuid, &carriers, &p.OutRateCard, &allowedCountries, &p.CallDuration, &p.CallDurationUsed, &p.Credit, &p.Amount); err != nil {
		return p, err
	}

	// Parse carriers JSON array
	in := []byte(carriers.String)
	err := json.Unmarshal(in, &p.Carriers)
	if err != nil {
		return p, err
	}

	// Set allowed countries - this is a JSON array string with format:
	// [{"country_name": "...", "country_prefix": "...", "country_code_iso2": "...", "country_code_iso3": "..."}]
	p.AllowedCountries = allowedCountries.String

	return p, nil
}

func (d DS) PlanLookup(planUuid string, companyUuid string) (datastore.Plan, bool) {
	p, err := d.planLookup(planUuid, companyUuid)
	if err != nil {
		d.logger.Error("could not select plans", zap.Error(err))
		return p, false
	}
	return p, true
}

func (d DS) PlanViaCompanyLookup(companyUuid string) (datastore.Plan, bool) {
	p, err := d.planViaCompanyLookup(companyUuid)
	if err != nil {
		d.logger.Error("could not select plans", zap.Error(err))
		return p, false
	}
	return p, true
}
