package mysql

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"go.uber.org/zap"
)

func requestedUserVariants(user string) (string, []string) {
	switch {
	case strings.HasSuffix(user, "_web"):
		return strings.TrimSuffix(user, "_web"), []string{"_web"}
	case strings.HasSuffix(user, "_hw"):
		return strings.TrimSuffix(user, "_hw"), []string{"_hw"}
	default:
		return user, []string{"", "_web", "_hw"}
	}
}

func (d DS) usergroupLookup(user string, domain string, variants []string) ([]datastore.SIPUser, error) {
	p := []datastore.SIPUser{}
	uniquename := "mcm_" + strings.TrimSuffix(domain, ".mycountrymobile.com")
	q := fmt.Sprintf("SELECT extension, users.uuid, concat(users.first_name,' ',users.last_name), users.caller_id, users.company_uuid FROM `users`, companies WHERE companies.uuid = users.company_uuid AND companies.db_name = '%s' AND extension = '%s'", uniquename, user)
	row := d.db.QueryRow(q)
	extension := sql.NullString{}
	uniquecode := sql.NullString{}
	callername := sql.NullString{}
	callerID := sql.NullString{}
	ownerID := sql.NullString{}
	if err := row.Scan(&extension, &uniquecode, &callername, &callerID, &ownerID); err != nil {
		return p, err
	}
	s := datastore.SIPUser{}
	for _, ut := range variants {
		if ut == "" {
			s.Exten = extension.String
		} else {
			s.Exten = extension.String + ut
		}

		s.UniqueCode = uniquecode.String
		s.CallerName = strings.TrimSpace(callername.String)
		s.OwnerID = ownerID.String
		s.CallTimeout = DefaultCallTimeout
		s.Domain = domain
		p = append(p, s)
	}

	return p, nil
}

func (d DS) UserGroupLookup(user string, domain string) ([]datastore.SIPUser, bool) {
	var err error
	d.logger.Info("User Group Lookup", zap.String("domain", domain), zap.String("User", user))

	baseUser, variants := requestedUserVariants(user)

	p, err := d.usergroupLookup(baseUser, domain, variants)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			d.logger.Info("user data not found", zap.String("user", baseUser), zap.String("domain", domain))
			return p, false
		}
		d.logger.Error("could not select user data", zap.Error(err))
		return p, false
	}
	return p, true
}
