package mysql

import (
	"database/sql"
	"encoding/json"
	"errors"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) numberLookup(number string) (datastore.Number, error) {
	n := datastore.Number{}

	// Use parameterized query to avoid SQL injection
	query := `SELECT did_numbers.uuid, did_numbers.company_uuid, site_uuid, COALESCE(did_numbers.user_uuid,(SELECT u.uuid FROM users u WHERE u.company_uuid = companies.uuid LIMIT 1)) AS user_uuid, did_number, did_name, 'A' as status, forward_call_actions, CONCAT(REPLACE(db_name, 'mcm_', ''), '.mycountrymobile.com') as domain FROM did_numbers JOIN companies ON companies.uuid = did_numbers.company_uuid  WHERE did_numbers.deleted_at is NULL and did_number LIKE ? AND LENGTH(?) > 8;`

	// Log the query and parameter for debugging
	d.logger.Debug("Executing number lookup", zap.String("number", number))

	// Execute the query with parameter
	row := d.db.QueryRow(query, "%"+number, number)

	var data []byte
	if err := row.Scan(
		&n.Uuid, &n.CompanyID, &n.SiteID, &n.UserID, &n.Number, &n.Name, &n.Status, &data, &n.Domain); err != nil {
		return n, err
	}

	if data != nil {
		if err := json.Unmarshal(data, &n.ForwardCallAction); err != nil {
			d.logger.Error("cannot unmarshal forward_call_actions", zap.Error(err))
		}
	}

	return n, nil
}

func (d DS) NumberLookup(number string) (datastore.Number, bool) {
	n, err := d.numberLookup(number)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			d.logger.Error("number data not found", zap.String("number", number))
			return n, false
		}
		d.logger.Error("could not select data", zap.Error(err))
		return n, false
	}

	return n, true
}
