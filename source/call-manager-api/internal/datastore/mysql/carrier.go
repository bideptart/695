package mysql

import (
	"database/sql"
	"fmt"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) carrierLookup(carrierUuid string) (datastore.Carriers, error) {
	c := datastore.Carriers{}
	q := fmt.Sprintf("SELECT uuid, ratecard_uuid, allow_codecs, host_ip_outbound, calllimit, add_prefix, remove_prefix FROM `providers` WHERE uuid = '%s'", carrierUuid)
	d.logger.Info("carrier lookup", zap.String("query", q))
	addPrefix := sql.NullString{}
	removePrefix := sql.NullString{}
	row := d.db.QueryRow(q)
	if err := row.Scan(&c.Uuid, &c.SellRateCard, &c.Codecs, &c.IP, &c.CallLimit, &addPrefix, &removePrefix); err != nil {
		return c, err
	}
	c.AddPrefix = addPrefix.String
	c.RemovePrefix = removePrefix.String
	return c, nil
}

func (d DS) CarrierLookup(carrierUuid string) (datastore.Carriers, bool) {
	p, err := d.carrierLookup(carrierUuid)
	if err != nil {
		d.logger.Error("could not select carrier", zap.Error(err))
		return p, false
	}
	return p, true
}
