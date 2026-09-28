package mysql

import (
	"encoding/json"
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) queueLookup(uuid string, domain string) (datastore.QueueInfoData, error) {
	c := datastore.QueueInfoData{}
	q := fmt.Sprintf("SELECT uuid, extension, company_uuid, domain, name, settings FROM queues WHERE (uuid = '%s' OR extension = '%s') AND domain = '%s' Limit 1 ", uuid, uuid, domain)
	row, err := d.db.Query(q)

	if err != nil {
		return c, err
	}
	defer row.Close()

	for row.Next() {
		q := datastore.QueueInfoData{}
		var settings []byte
		err := row.Scan(&q.Uuid, &q.Exten, &q.CompanyUuid, &q.Domain, &q.Name, &settings)
		if err != nil {
			d.logger.Error("could not select queue data next", zap.Error(err))
			return c, err
		}

		// Parse settings JSON to populate queue fields
		if settings != nil {
			if err := json.Unmarshal(settings, &q.QueueSettings); err != nil {
				d.logger.Error("could not parse queue settings JSON", zap.Error(err))
			}
		}

		c = q
	}

	return c, nil
}

func (d DS) QueueLookup(uuid string, domain string) (datastore.QueueInfoData, bool) {
	c, err := d.queueLookup(uuid, domain)
	if err != nil {
		d.logger.Error("QueueLookup failed", zap.String("uuid", uuid), zap.String("domain", domain), zap.Error(err))
		return c, false
	}

	// Check if queue was found (has a UUID)
	if c.Uuid == "" {
		d.logger.Info("Queue not found", zap.String("uuid", uuid), zap.String("domain", domain))
		return datastore.QueueInfoData{}, false
	}

	return c, true
}
