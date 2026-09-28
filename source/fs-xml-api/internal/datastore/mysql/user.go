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

func (d DS) userLookup(user string, domain string) (datastore.UserInfo, error) {
	c := datastore.UserInfo{}
	uniquename := "mcm_" + strings.TrimSuffix(domain, ".mycountrymobile.com")

	q := fmt.Sprintf("SELECT users.uuid, users.site_uuid, extension, users.company_uuid, concat(users.first_name,' ',users.last_name), users.caller_id, companies.plan_uuid, companies.amount, companies.call_duration, users.status, settings, greetings, call_forwarding, socket_status FROM `users`, companies WHERE companies.uuid = users.company_uuid AND companies.db_name = '%s' AND extension = '%s' ", uniquename, user)
	row := d.db.QueryRow(q)
	var setting []byte
	var greetings []byte
	var forwarding []byte
	if err := row.Scan(&c.Uuid, &c.SiteID, &c.Exten, &c.CompanyUuid, &c.Name, &c.CallerID, &c.PlanUuid, &c.CallCredit, &c.FreeMins, &c.Status, &setting, &greetings, &forwarding, &c.SocketStatus); err != nil {
		return c, err
	}
	if setting != nil {
		err := json.Unmarshal(setting, &c.UserSetting)
		if err != nil {
			d.logger.Error("cannot unmarshal personal setting", zap.Error(err))
		}
		// if err = json.Unmarshal(c.Setting.OperationalHours.OfficeHour, &c.RawOfficeHour); err != nil {
		// 	d.logger.Error("cannot unmarshal personal setting", zap.Error(err))
		// }
	}
	if greetings != nil {
		err := json.Unmarshal(greetings, &c.Media)
		if err != nil {
			d.logger.Error("cannot unmarshal greeting", zap.Error(err))
		}

	}
	if forwarding != nil {
		err := json.Unmarshal(forwarding, &c.CallSetting)
		if err != nil {
			d.logger.Error("cannot unmarshal call setting", zap.Error(err))
		}
	}
	return c, nil
}

func (d DS) userLookupByAccountCode(accountCode string, domain string) (datastore.UserInfo, error) {
	c := datastore.UserInfo{}
	uniquename := "mcm_" + strings.TrimSuffix(domain, ".mycountrymobile.com")

	q := fmt.Sprintf("SELECT users.uuid, extension, users.company_uuid, concat(users.first_name,' ',users.last_name), users.caller_id, companies.plan_uuid, companies.amount, companies.call_duration, users.status, settings, greetings, call_forwarding FROM `users`, companies WHERE companies.uuid = users.company_uuid AND companies.db_name = '%s' AND users.uuid = '%s'", uniquename, accountCode)
	row := d.db.QueryRow(q)
	var setting []byte
	var greetings []byte
	var forwarding []byte
	if err := row.Scan(&c.Uuid, &c.Exten, &c.CompanyUuid, &c.Name, &c.CallerID, &c.PlanUuid, &c.CallCredit, &c.FreeMins, &c.Status, &setting, &greetings, &forwarding); err != nil {
		return c, err
	}
	if setting != nil {
		err := json.Unmarshal(setting, &c.UserSetting)
		if err != nil {
			d.logger.Error("cannot unmarshal personal setting", zap.Error(err))
		}
	}
	if greetings != nil {
		err := json.Unmarshal(greetings, &c.Media)
		if err != nil {
			d.logger.Error("cannot unmarshal greeting", zap.Error(err))
		}
	}
	if forwarding != nil {
		err := json.Unmarshal(forwarding, &c.CallSetting)
		if err != nil {
			d.logger.Error("cannot unmarshal call setting", zap.Error(err))
		}
	}
	return c, nil
}

func (d DS) userLookupByCompanyUuid(companyUuid string) (datastore.UserInfo, error) {
	c := datastore.UserInfo{}

	q := fmt.Sprintf("SELECT users.uuid, extension, users.company_uuid, concat(users.first_name,' ',users.last_name), users.caller_id, companies.plan_uuid, companies.amount, companies.call_duration, users.status, settings, greetings, call_forwarding FROM `users`, companies WHERE users.deleted_at is NULL ANd users.role = 'ADMIN' AND users.company_uuid = companies.uuid AND companies.uuid = '%s' LIMIT 1", companyUuid)
	row := d.db.QueryRow(q)
	var setting []byte
	var greetings []byte
	var forwarding []byte
	if err := row.Scan(&c.Uuid, &c.Exten, &c.CompanyUuid, &c.Name, &c.CallerID, &c.PlanUuid, &c.CallCredit, &c.FreeMins, &c.Status, &setting, &greetings, &forwarding); err != nil {
		return c, err
	}
	if setting != nil {
		err := json.Unmarshal(setting, &c.UserSetting)
		if err != nil {
			d.logger.Error("cannot unmarshal personal setting", zap.Error(err))
		}
	}
	if greetings != nil {
		err := json.Unmarshal(greetings, &c.Media)
		if err != nil {
			d.logger.Error("cannot unmarshal greeting", zap.Error(err))
		}
	}
	if forwarding != nil {
		err := json.Unmarshal(forwarding, &c.CallSetting)
		if err != nil {
			d.logger.Error("cannot unmarshal call setting", zap.Error(err))
		}
	}
	return c, nil
}

func (d DS) UserLookup(user string, domain string) (datastore.UserInfo, bool) {
	c, err := d.userLookup(user, domain)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			d.logger.Info("user data not found", zap.String("user", user), zap.String("domain", domain))
			return c, false
		}
		d.logger.Error("could not select data", zap.Error(err))
		return c, false
	}
	return c, true
}

func (d DS) UserLookupByAccountCode(user string, domain string) (datastore.UserInfo, bool) {
	c, err := d.userLookupByAccountCode(user, domain)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			d.logger.Info("user data not found", zap.String("user", user), zap.String("domain", domain))
			return c, false
		}
		d.logger.Error("could not select data", zap.Error(err))
		return c, false
	}
	return c, true
}

func (d DS) UserLookupByCompanyUuid(company_uuid string) (datastore.UserInfo, bool) {
	c, err := d.userLookupByCompanyUuid(company_uuid)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			d.logger.Info("company data not found", zap.String("company_uuid", company_uuid))
			return c, false
		}
		d.logger.Error("could not select data", zap.Error(err))
		return c, false
	}
	return c, true
}
