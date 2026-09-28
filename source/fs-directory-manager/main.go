package main

import (
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/config"
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore/mongodb"
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore/mysql"
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/docstore/badger"
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/freeswitch/xmlcurl/directory"
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/logger"
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/probes"
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/serverhttp"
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

	var ds datastore.DS

	// Initialize the appropriate datastore based on configuration
	switch c.Datastore.Mode {
	case "mongodb":
		logger.Info("Initializing MongoDB datastore")
		mongoDS, err := mongodb.New(c.MongoDB.URI, c.MongoDB.Database, c.DatabasePrefix, c.BaseDomain, logger)
		if err != nil {
			logger.Fatal("could not setup mongodb package", zap.Error(err))
		}
		defer mongoDS.Close()
		ds = mongoDS
	case "mysql":
		fallthrough
	default:
		logger.Info("Initializing MySQL datastore")
		mysqlDS, err := mysql.New(c.MySQL.DSN, logger)
		if err != nil {
			logger.Fatal("could not setup mysql package", zap.Error(err))
		}
		defer mysqlDS.Close()
		ds = mysqlDS
	}

	x, err := badger.New(c.BadgerDB.Directory, logger)
	if err != nil {
		logger.Fatal("could not setup badger", zap.Error(err))
		return
	}
	defer x.Close()

	d, err := directory.New(ds, c.HTTPExternalAddr, logger)
	if err != nil {
		logger.Fatal("could not setup directory", zap.Error(err))
	}

	err = serverhttp.ListenAndServe(c.HTTPListenAddr, c.TemplatesDir, d, logger)
	if err != nil {
		logger.Fatal("could not setup http server", zap.Error(err))
	}
}
