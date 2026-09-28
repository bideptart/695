package main

import (
	"bitbucket.org/mycountrymobile/call-manager-api/internal/config"
	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore/mongodb"
	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore/mysql"
	"bitbucket.org/mycountrymobile/call-manager-api/internal/docstore/badger"
	"bitbucket.org/mycountrymobile/call-manager-api/internal/logger"
	"bitbucket.org/mycountrymobile/call-manager-api/internal/probes"
	rate "bitbucket.org/mycountrymobile/call-manager-api/internal/rate"
	"bitbucket.org/mycountrymobile/call-manager-api/internal/serverhttp"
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

	// Initialize datastore based on configuration
	var d datastore.DS
	switch c.Datastore.Mode {
	case "mysql":
		logger.Info("initializing MySQL datastore")
		mysqlDS, err := mysql.New(c.MySQL.DSN, logger)
		if err != nil {
			logger.Fatal("could not setup MySQL datastore", zap.Error(err))
		}
		d = mysqlDS
	case "mongodb":
		logger.Info("initializing MongoDB datastore")
		mongoDB, err := mongodb.New(c.MongoDB.URI, c.MongoDB.Database, logger)
		if err != nil {
			logger.Fatal("could not setup MongoDB datastore", zap.Error(err))
		}
		d = mongoDB
	default:
		logger.Fatal("invalid datastore mode",
			zap.String("mode", c.Datastore.Mode),
			zap.String("expected", "mysql or mongodb"))
	}
	defer d.Close()
	logger.Info("datastore initialized successfully", zap.String("mode", c.Datastore.Mode))

	x, err := badger.New(c.BadgerDB.Directory, logger)
	if err != nil {
		logger.Fatal("could not setup badger", zap.Error(err))
		return
	}
	defer x.Close()

	s, err := rate.New(d, x, c.NATS.Name, c.NATS.URL, c.NATS.RateDataSubj, logger)
	if err != nil {
		logger.Fatal("could not setup package", zap.Error(err))
	}
	defer s.Close()

	err = serverhttp.ListenAndServeWithKamailio(c.HTTP.ListenAddr, s, logger)
	if err != nil {
		logger.Fatal("could not setup http server", zap.Error(err))
	}
}
