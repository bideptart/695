package main

import (
	"bitbucket.org/capanicus/monorepo/shared/log"
	"bitbucket.org/capanicus/monorepo/shared/probes"
	"bitbucket.org/capanicus/ucaas-xml-api/internal/config"
	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore/mongodb"
	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore/mysql"
	"bitbucket.org/capanicus/ucaas-xml-api/internal/docstore/badger"
	"bitbucket.org/capanicus/ucaas-xml-api/internal/freeswitch/xmlcurl/dialplan"
	"bitbucket.org/capanicus/ucaas-xml-api/internal/serverhttp"
	"go.uber.org/zap"
)

func main() {
	c := config.LoadConfig()
	logger := log.New()
	logger.Debug("debug enabled")

	err := probes.New()
	if err != nil {
		logger.Fatal("could not setup error probes", zap.Error(err))
	}

	// Initialize datastore based on configuration mode
	var ds datastore.DS
	var queueStore datastore.QueueStore
	var aiStore datastore.AIStore
	switch c.Datastore.Mode {
	case "mysql":
		logger.Info("Using MySQL datastore")
		mysqlDS, err := mysql.New(c.MySQL.DSN, c.DatabasePrefix, c.BaseDomain, logger)
		if err != nil {
			logger.Fatal("could not setup mysql package", zap.Error(err))
		}
		ds = mysqlDS
		defer mysqlDS.Close()

	case "mongodb":
		logger.Info("Using MongoDB datastore")
		mongoDB, err := mongodb.New(c.MongoDB.URI, c.MongoDB.Database, c.DatabasePrefix, c.BaseDomain, logger)
		if err != nil {
			logger.Fatal("could not setup mongodb package", zap.Error(err))
		}
		ds = mongoDB
		queueStore = mongoDB
		aiStore = mongoDB
		defer mongoDB.Close()

	default:
		logger.Fatal("invalid datastore mode, use 'mysql' or 'mongodb'", zap.String("mode", c.Datastore.Mode))
	}

	if queueStore == nil {
		logger.Info("Using MongoDB queue store")
		queueMongoDB, err := mongodb.New(c.MongoDB.URI, c.MongoDB.Database, c.DatabasePrefix, c.BaseDomain, logger)
		if err != nil {
			logger.Fatal("could not setup mongodb queue store", zap.Error(err))
		}
		queueStore = queueMongoDB
		defer queueMongoDB.Close()
	}

	if aiStore == nil {
		logger.Info("Using MongoDB ai store")
		aiMongoDB, err := mongodb.New(c.MongoDB.URI, c.MongoDB.Database, c.DatabasePrefix, c.BaseDomain, logger)
		if err != nil {
			logger.Fatal("could not setup mongodb ai store", zap.Error(err))
		}
		aiStore = aiMongoDB
		defer aiMongoDB.Close()
	}

	x, err := badger.New(c.BadgerDB.Directory, logger)
	if err != nil {
		logger.Fatal("could not setup badger", zap.Error(err))
		return
	}
	defer x.Close()

	i, err := dialplan.New(ds, queueStore, aiStore, c.DefaultVoicemailExtension, c.DefaultTrunk, c.RecordingPath, c.HTTPExternalAPIAddr, c.HTTPMediaAPIAddr, c.HTTPRatesAPIAddr, c.KamailioRPCAddr, c.PrivateCallSecret, c.AIExtension, c.AIUrl, x, c.DatabasePrefix, c.BaseDomain, logger)
	if err != nil {
		logger.Fatal("could not setup directory", zap.Error(err))
	}

	err = serverhttp.ListenAndServe(c.HTTPListenAddr, c.TemplatesDir, i, logger)
	if err != nil {
		logger.Fatal("could not setup http server", zap.Error(err))
	}
}
