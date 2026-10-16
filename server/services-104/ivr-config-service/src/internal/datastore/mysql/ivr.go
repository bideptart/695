package mysql

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"go.uber.org/zap"
)

// A tenant schema name is mcm_<label>, where <label> is the first part of the
// tenant's SIP domain. Both pieces arrive from the switch, so neither is trusted:
// the schema name is checked against this pattern before it is put into the
// query (identifiers cannot be bound as parameters), and the menu id is bound.
var (
	tenantLabelPattern = regexp.MustCompile(`^[A-Za-z0-9_]{1,48}$`)
	menuIDPattern      = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)
)

const baseDomainSuffix = ".mycountrymobile.com"

// TenantSchema returns the tenant schema for a SIP domain, or "" when the domain
// is not one this platform issues.
func TenantSchema(domain string) string {
	domain = strings.TrimSpace(domain)
	if !strings.HasSuffix(domain, baseDomainSuffix) {
		return ""
	}
	label := strings.TrimSuffix(domain, baseDomainSuffix)
	if !tenantLabelPattern.MatchString(label) {
		return ""
	}
	return "mcm_" + label
}

// errNoMenu is returned when the menu id is not in the tenant's ivrs table.
var errNoMenu = errors.New("no such ivr")

func (d DS) ivrsLookup(uuid string, domain string) (datastore.IVR, error) {
	i := datastore.IVR{}
	dbName := TenantSchema(domain)
	if dbName == "" {
		return i, fmt.Errorf("refusing domain %q: not a tenant domain", domain)
	}
	if !menuIDPattern.MatchString(uuid) {
		return i, fmt.Errorf("refusing menu id: unexpected characters")
	}
	q := fmt.Sprintf("select `uuid`, `name`, `created_by`, `settings` , `ivr_option`, 5*1000 as timeout, 3,  4, `generic_keys` from `%s`.ivrs where uuid = ? limit 1", dbName)
	r1, err := d.db.Query(q, uuid)
	if err != nil {
		d.logger.Error("cannot query ivr", zap.Error(err))
		return i, err
	}
	defer r1.Close()
	var data []byte
	var genericKeys []byte
	var setting []byte
	found := false
	for r1.Next() {
		var name, createdBy sql.NullString
		if err := r1.Scan(&i.Uuid, &name, &createdBy, &setting, &data, &i.Timeout, &i.MaxTimeouts, &i.MaxFailures, &genericKeys); err != nil {
			return i, err
		}
		i.Name = name.String
		i.UserUuid = createdBy.String
		found = true
	}
	if err := r1.Err(); err != nil {
		return i, err
	}
	if !found {
		return i, errNoMenu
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

// IvrsLookup answers false when the menu does not exist or cannot be read.
//
// It used to answer true in every case, so an unknown or mistyped menu id was
// rendered as a menu with no name and no prompts. FreeSWITCH then failed to
// find the menu it asked for anyway; "not found" says the same thing honestly.
func (d DS) IvrsLookup(uuid string, domain string) (datastore.IVR, bool) {
	i, err := d.ivrsLookup(uuid, domain)
	if err != nil {
		if errors.Is(err, errNoMenu) {
			d.logger.Info("ivr not found", zap.String("menu", uuid), zap.String("domain", domain))
		} else {
			d.logger.Error("ivr lookup failed", zap.String("menu", uuid), zap.String("domain", domain), zap.Error(err))
		}
		return datastore.IVR{}, false
	}
	return i, true
}
