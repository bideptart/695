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

// func (d DS) GetDbInfo(domain string) (datastore.DomainInfo, error) {
// 	di := datastore.DomainInfo{}
// 	q := fmt.Sprintf("select db_name from users where is_active = '1' AND  domain = '%s' limit 1", domain)
// 	row := d.db.QueryRow(q)
// 	dbName := sql.NullString{}
// 	if err := row.Scan(&dbName); err != nil {
// 		d.logger.Error("could not choose db name", zap.Error(err))
// 		return di, err
// 	}
// 	di.DbName = dbName.String
// 	di.Domain = domain
// 	return di, nil
// }

func (d DS) groupLookup(uuid string, domain string) (datastore.Group, error) {

	g := datastore.Group{}
	dbName := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)

	q := fmt.Sprintf("select `name`, `uuid`, `created_by`, `extension`, `members`, `forward_call_actions` from `%s`.`ring_groups` where uuid = '%s'", dbName, uuid)
	r1, err := d.db.Query(q)
	if err != nil {
		d.logger.Error("cannot query group", zap.Error(err))
		return g, err
	}
	defer r1.Close()
	var data []byte
	var ca []byte
	for r1.Next() {
		if err := r1.Scan(&g.Name, &g.Uuid, &g.UserUuid, &g.Exten, &data, &ca); err != nil {
			return g, err
		}
	}
	err = json.Unmarshal(data, &g.Members)
	if err != nil {
		d.logger.Error("cannot unmarshal group members", zap.Error(err))
		return g, err
	}
	if ca != nil {
		err := json.Unmarshal(ca, &g.CallAction)
		if err != nil {
			d.logger.Error("cannot unmarshal call actions hours", zap.Error(err))
		}
	}
	return g, nil
}

func (d DS) GroupLookup(exten string, domain string) (datastore.Group, bool) {
	g, err := d.groupLookup(exten, domain)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			d.logger.Info("group data not found", zap.String("user", exten), zap.String("domain", domain))
			return g, false
		}
		d.logger.Error("could not select group data", zap.Error(err))
		return g, false
	}
	return g, true
}
