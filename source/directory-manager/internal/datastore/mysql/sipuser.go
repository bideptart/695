package mysql

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) sipUserLookup(user string, domain string, ut string) (datastore.SIPUser, error) {
	s := datastore.SIPUser{}
	uniquename := "mcm_" + strings.TrimSuffix(domain, ".mycountrymobile.com")

	// row := d.db.QueryRow("select extension, uniquecode, first_name, callerID, if(parentID > 0, parentID, customerID) as OwnerID from customers where status = 'A' AND extension = ? and domain = ?", user, domain)
	q := fmt.Sprintf("SELECT extension, users.uuid, concat(users.first_name,' ',users.last_name), users.caller_id, users.company_uuid FROM `users`, companies WHERE companies.uuid = users.company_uuid AND companies.db_name = '%s' AND extension = '%s'", uniquename, user)
	row := d.db.QueryRow(q)
	extension := sql.NullString{}
	// record := sql.NullBool{}
	uniquecode := sql.NullString{}
	callerID := sql.NullString{}
	callername := sql.NullString{}
	ownerID := sql.NullString{}
	if err := row.Scan(&extension, &uniquecode, &callername, &callerID, &ownerID); err != nil {
		return s, err
	}

	if ut != "" {
		s.Exten = ut + extension.String
	} else {
		s.Exten = extension.String
	}

	s.UniqueCode = uniquecode.String
	s.CallerID = callerID.String
	s.CallerName = strings.TrimSpace(callername.String)
	s.OwnerID = ownerID.String
	s.CallTimeout = DefaultCallTimeout
	return s, nil
}

func (d DS) UserLookup(user string, domain string) (datastore.SIPUser, bool) {
	//  Check for user type and remove suffixes _web, _hw
	ut := ""

	// Remove _web or _hw suffix if exists
	if strings.HasSuffix(user, "_web") {
		user = strings.TrimSuffix(user, "_web")
		ut = "web"
	} else if strings.HasSuffix(user, "_hw") {
		user = strings.TrimSuffix(user, "_hw")
		ut = "hw"
	}

	c, err := d.sipUserLookup(user, domain, ut)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			d.logger.Info("user data not found", zap.String("user", user), zap.String("office id", domain))
			return c, false
		}
		d.logger.Error("could not select data", zap.Error(err))
		return c, false
	}
	d.logger.Debug("checking for WebRTC user", zap.String("user", user), zap.String("office id", domain))
	if ut == "hw" {
		d.logger.Debug("detected hardware Phone for user", zap.String("user", user), zap.String("domain", domain))
		c.WebRTC = false
	} else {
		c.WebRTC = true
	}

	return c, true
}
