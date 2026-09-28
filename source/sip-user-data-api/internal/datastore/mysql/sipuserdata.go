package mysql

import (
	"database/sql"
	"errors"
	"regexp"
	"strings"

	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) selectSIPUserData(rows *sql.Rows) ([]datastore.SIPUserData, error) {
	s := []datastore.SIPUserData{}
	defer rows.Close()
	for rows.Next() {
		r := datastore.SIPUserData{}
		id := sql.NullString{}
		username := sql.NullString{}
		password := sql.NullString{}
		realm := sql.NullString{}

		if err := rows.Scan(&id, &username, &password, &realm); err != nil {
			return s, err
		}
		r.ID = id.String
		r.Username = username.String
		r.Password = password.String
		r.Domain = realm.String
		s = append(s, r)
	}
	if err := rows.Err(); err != nil {
		return s, err
	}
	return s, nil
}

func (d DS) sipUserData(username string, domain string) (datastore.SIPUserData, error) {
	c := datastore.SIPUserData{}
	uniquename := "mcm_" + strings.TrimSuffix(domain, ".mycountrymobile.com")
	q := "SELECT users.uuid, extension as username, password, ? as domain FROM `users`, `companies` WHERE users.deleted_at IS NULL AND companies.uuid = users.company_uuid AND companies.db_name = ? AND extension = ?"
	rows, err := d.db.Query(q, domain, uniquename, username)
	if err != nil {
		return c, err
	}
	s, err := d.selectSIPUserData(rows)

	if err != nil {
		return c, err
	}
	if len(s) == 0 {
		return c, sql.ErrNoRows
	}
	x := s[0]
	return x, nil
}

func (d DS) SIPUserData(username string, domain string) (datastore.SIPUserData, bool) {
	if username == "jigasi" {
		r := datastore.SIPUserData{}
		r.ID = "1"
		r.Username = "jigasi"
		r.Password = "ScbeLXPWqpZaJwT2zbwHrL"
		r.Domain = domain
		return r, true
	}
	// Remove _web, _hw, _mobile
	c, err := d.sipUserData(regexp.MustCompile(`[^0-9]+`).ReplaceAllString(username, ""), domain)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			d.logger.Error("could not select data", zap.Error(err))
		}
		return c, false
	}
	c.Username = username // reverting back to request
	return c, true
}
