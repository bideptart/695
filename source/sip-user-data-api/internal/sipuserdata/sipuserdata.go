package sipuserdata

import (
	"encoding/json"

	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/datastore"
	"github.com/nats-io/nats.go"
	"go.uber.org/zap"
)

type API struct {
	ds                  datastore.DS
	nc                  *nats.Conn
	natsSIPUserDataSubj string
	logger              *zap.Logger
}

func New(ds datastore.DS, natsName string, natsURL string, natsSIPUserDataSubj string, l *zap.Logger) (API, error) {
	x := API{
		ds:                  ds,
		natsSIPUserDataSubj: natsSIPUserDataSubj,
		logger:              l,
	}
	opts := []nats.Option{nats.Name(natsName)}
	nc, err := nats.Connect(natsURL, opts...)
	if err != nil {
		return x, err
	}
	x.nc = nc
	nc.Subscribe("sip.user.lookup", func(msg *nats.Msg) {
		x.natsSIPUserLookup(msg)
	})
	err = x.nc.Flush()
	if err != nil {
		return x, err
	}
	x.logger.Info("nats connected", zap.String("url", natsURL))
	return x, nil
}

func (a API) Close() {
	a.logger.Debug("closing pkg")
}

func (a API) natsSIPUserLookup(m *nats.Msg) {
	type user struct {
		Username string `json:"username"`
		Domain   string `json:"domain"`
	}
	u := user{}
	err := json.Unmarshal(m.Data, &u)
	if err != nil {
		a.logger.Error("could not unmarshal", zap.Error(err), zap.ByteString("message body", m.Data))
		return
	}
	s, ok := a.sipUserLookup(u.Username, u.Domain)
	if !ok {
		a.logger.Info("could not lookup user", zap.String("username", u.Username), zap.String("domain", u.Domain))
		return
	}
	err = a.sipUserUpdate(s)
	if err != nil {
		a.logger.Error("could not update sip user", zap.Error(err), zap.String("username", u.Username), zap.String("domain", u.Domain))
	}
}
