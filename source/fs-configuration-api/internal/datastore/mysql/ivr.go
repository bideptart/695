package mysql

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) ivrsLookup(uuid string, domain string) (datastore.IVR, error) {
	i := datastore.IVR{}
	dbName := "mcm_" + strings.TrimSuffix(domain, ".mycountrymobile.com")
	q := fmt.Sprintf("select `uuid`, `name`, `created_by`, `settings` , `ivr_option`, 5*1000 as timeout, 3,  4, `generic_keys` from `%s`.ivrs where uuid = '%s'", dbName, uuid)
	r1, err := d.db.Query(q)
	if err != nil {
		d.logger.Error("cannot query ivr", zap.Error(err))
		return i, err
	}
	defer r1.Close()
	var data []byte
	var genericKeys []byte
	var setting []byte
	for r1.Next() {
		if err := r1.Scan(&i.Uuid, &i.Name, &i.UserUuid, &setting, &data, &i.Timeout, &i.MaxTimeouts, &i.MaxFailures, &genericKeys); err != nil {
			return i, err
		}
	}

	if genericKeys != nil {
		err = json.Unmarshal(genericKeys, &i.GenericKeys)
		if err != nil {
			d.logger.Error("cannot unmarshal genericKeys", zap.Error(err))
		}
	}

	if data != nil {
		err = json.Unmarshal(data, &i.Options)
		if err != nil {
			d.logger.Error("cannot unmarshal optionsJSON", zap.Error(err))
		}
	}

	if setting != nil {
		err = json.Unmarshal(setting, &i.Setting)
		if err != nil {
			d.logger.Error("cannot unmarshal Media", zap.Error(err))
		}
	}
	return i, nil
}

func (d DS) IvrsLookup(uuid string, domain string) (datastore.IVR, bool) {
	i, err := d.ivrsLookup(uuid, domain)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			d.logger.Error("no ivr data!!", zap.Error(err))
		}
	}
	return i, true
}
