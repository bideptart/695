package mysql

import (
	"fmt"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) ratesLookup(number string, rateCardUuid string) (datastore.RateCard, error) {
	r := datastore.RateCard{}
	q := fmt.Sprintf("SELECT id, rate, status, ratecard_uuid, destination, dialprefix, billingblock, progressiveblock, alpha2code FROM call_rates WHERE (dialprefix LIKE '"+string(number[0:6])+"' OR dialprefix LIKE '"+string(number[0:5])+"' OR dialprefix LIKE '"+string(number[0:4])+"' OR dialprefix LIKE '"+string(number[0:3])+"' OR dialprefix LIKE '"+string(number[0:2])+"' OR dialprefix LIKE '"+string(number[0:1])+"') AND ratecard_uuid = '%s' ORDER BY dialprefix desc, rate asc limit 1", rateCardUuid)
	d.logger.Info("rates lookup", zap.String("query", q))
	row := d.db.QueryRow(q)
	if err := row.Scan(&r.RateID, &r.Rate, &r.Status, &r.Uuid, &r.Destination, &r.Prefix, &r.BillingBlock, &r.ProgressiveBlock, &r.Alpha2Code); err != nil {
		return r, err
	}
	return r, nil
}

func (d DS) RatesLookup(number string, rateCardUuid string) (datastore.RateCard, bool) {
	p, err := d.ratesLookup(number, rateCardUuid)
	if err != nil {
		d.logger.Error("could not select rates", zap.Error(err))
		return p, false
	}
	return p, true
}
