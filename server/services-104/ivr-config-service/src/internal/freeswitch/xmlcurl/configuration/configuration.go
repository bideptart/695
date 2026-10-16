package configuration

import (
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/ivr"
	"go.uber.org/zap"
)

const (
	DefaultTimeZone       = "America/New_York"
	DefaultCallTimeout    = 20
	DefaultCallOutTimeout = 30
	DefaultPrefix         = ""
)

type Configuration struct {
	ds                  datastore.DS
	ivr                 ivr.Ivr
	logger              *zap.Logger
	httpExternalAPIAddr string
	defaultTrunk        string
}

func New(ds datastore.DS, logger *zap.Logger, defaultTrunk string, httpExternalAddr string) (Configuration, error) {
	con := Configuration{
		ds:                  ds,
		logger:              logger,
		httpExternalAPIAddr: httpExternalAddr,
		defaultTrunk:        defaultTrunk,
	}
	return con, nil
}

// func (c Configuration) CallCenterLookup() (datastore.CallcenterData, bool) {
// 	c.logger.Debug("Look up for callcenter queues")

// 	cc, ok := c.ds.CallCenterLookup()
// 	if !ok {
// 		c.logger.Info("CallCenter Queues not found")
// 		return datastore.CallcenterData{}, false
// 	}
// 	return cc, true
// }

// func (c Configuration) IvrDialplanXML(ctx context.Context, context string, domain string, ivrUuid string) (datastore.IVR, bool) {
// 	i, ok := c.ivr.ivrXML(ctx, domain, ivrUuid)
// 	if !ok {
// 		c.logger.Debug("Error in IvrDialplanXML")
// 		return datastore.IVR{}, false
// 	}
// 	return i, true
// }
