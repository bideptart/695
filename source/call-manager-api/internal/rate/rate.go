package rate

import (
	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
	"bitbucket.org/mycountrymobile/call-manager-api/internal/docstore"
	"github.com/nats-io/nats.go"
	"go.uber.org/zap"
)

type API struct {
	ds               datastore.DS
	dcs              docstore.DS
	nc               *nats.Conn
	natsRateDataSubj string
	logger           *zap.Logger
}

func New(ds datastore.DS, dcs docstore.DS, natsName string, natsURL string, natsRateDataSubj string, l *zap.Logger) (API, error) {
	x := API{
		ds:               ds,
		dcs:              dcs,
		natsRateDataSubj: natsRateDataSubj,
		logger:           l,
	}
	opts := []nats.Option{nats.Name(natsName)}
	nc, err := nats.Connect(natsURL, opts...)
	if err != nil {
		return x, err
	}
	x.nc = nc
	nc.Subscribe("rate.lookup", func(msg *nats.Msg) {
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
	// type user struct {
	// 	Username string `json:"username"`
	// 	Domain   string `json:"domain"`
	// }
	// u := user{}
	// err := json.Unmarshal(m.Data, &u)
	// if err != nil {
	// 	a.logger.Error("could not unmarshal", zap.Error(err), zap.ByteString("message body", m.Data))
	// 	return
	// }
	// s, ok := a.sipUserLookup(u.Username, u.Domain)
	// if !ok {
	// 	a.logger.Info("could not lookup user", zap.String("username", u.Username), zap.String("domain", u.Domain))
	// 	return
	// }
	// err = a.sipUserUpdate(s)
	// if err != nil {
	// 	a.logger.Error("could not update sip user", zap.Error(err), zap.String("username", u.Username), zap.String("domain", u.Domain))
	// }
}
