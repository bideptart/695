package main

import (
	"fmt"

	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/config"
	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/datastore"
	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/datastore/mongodb"
	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/datastore/mysql"
	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/logger"
	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/probes"
	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/serverhttp"
	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/sipuserdata"
	"go.uber.org/zap"
)

func main() {
	c := config.LoadConfig()
	logger := logger.New()
	logger.Debug("debug enabled")

	err := probes.New()
	if err != nil {
		logger.Fatal("could not setup error probes", zap.Error(err))
	}

	var d datastore.DS
	switch c.Datastore.Mode {
	case "mysql":
		d, err = mysql.New(c.MySQL.DSN, logger)
		if err != nil {
			logger.Fatal("could not setup mysql datastore", zap.Error(err))
		}
		logger.Info("using MySQL database")
	case "mongodb":
		d, err = mongodb.New(c.MongoDB.URI, c.TenantDatabasePrefix, c.BaseDomain, c.MongoDB.Database, logger)
		if err != nil {
			logger.Fatal("could not setup mongodb datastore", zap.Error(err))
		}
		logger.Info("using MongoDB database")
	default:
		logger.Fatal(fmt.Sprintf("unsupported database type: %s (supported: mysql, mongodb)", c.Datastore.Mode))
	}
	defer d.Close()

	s, err := sipuserdata.New(d, c.NATS.Name, c.NATS.URL, c.NATS.SIPUserDataSubj, logger)
	if err != nil {
		logger.Fatal("could not setup package", zap.Error(err))
	}
	defer s.Close()

	err = serverhttp.ListenAndServe(c.HTTP.ListenAddr, c.TenantDatabasePrefix, s, logger)
	if err != nil {
		logger.Fatal("could not setup http server", zap.Error(err))
	}
}
