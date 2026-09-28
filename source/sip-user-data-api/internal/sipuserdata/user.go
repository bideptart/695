package sipuserdata

import (
	"encoding/json"

	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/datastore"
	"go.uber.org/zap"
)

type SIPUser struct {
	ID        string `json:"id"`
	Username  string `json:"username"`
	Domain    string `json:"domain"`
	Password  string `json:"password"`
	ZohoToken string `json:"token"`
}

func fromDatastore(c datastore.SIPUserData) (SIPUser, error) {
	j := SIPUser{
		ID:       c.ID,
		Username: c.Username,
		Domain:   c.Domain,
		Password: c.Password,
	}
	return j, nil
}

func (a API) user(username string, domain string) (SIPUser, bool) {
	s, ok := a.ds.SIPUserData(username, domain)
	if !ok {
		a.logger.Info("user not found", zap.String("username", username), zap.String("domain", domain))
		return SIPUser{}, false
	}
	v, err := fromDatastore(s)
	if err != nil {
		a.logger.Error("could not convert sip user", zap.String("username", username), zap.String("domain", domain), zap.Error(err))
		return SIPUser{}, false
	}
	return v, true
}

func (a API) sipUserUpdate(s SIPUser) error {
	b, err := json.Marshal(&s)
	if err != nil {
		return err
	}
	err = a.nc.Publish(a.natsSIPUserDataSubj, b)
	if err != nil {
		return err
	}
	return nil
}

func (a API) sipUserLookup(username string, domain string) (SIPUser, bool) {
	s, ok := a.user(username, domain)
	if !ok {
		return s, false
	}
	a.logger.Debug("published user data", zap.String("user id", s.ID))
	err := a.sipUserUpdate(s)
	if err != nil {
		a.logger.Error("could not publish sip user update", zap.Error(err))
	}
	return s, true
}

func (a API) SIPUserLookup(username string, domain string) (SIPUser, bool) {
	s, ok := a.sipUserLookup(username, domain)
	return s, ok
}
