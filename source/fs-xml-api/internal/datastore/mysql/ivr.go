package mysql

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) ivrsLookup(uuid string, domain string) (datastore.IVR, error) {
	i := datastore.IVR{}
	dbName := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)

	q := fmt.Sprintf("select `uuid`, `name`, `extension`, `settings` from `%s`.ivrs where uuid = '%s'", dbName, uuid)

	r1, _ := d.db.Query(q)
	var setting []byte

	defer r1.Close()
	for r1.Next() {
		if err := r1.Scan(&i.Uuid, &i.Name, &i.Exten, &setting); err != nil {
			return i, err
		}
	}
	if setting != nil {
		err := json.Unmarshal(setting, &i.Setting)
		if err != nil {
			d.logger.Error("cannot unmarshal ivr setting", zap.Error(err))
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
