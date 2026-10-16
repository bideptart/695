package main

import (
	"strings"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/config"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore/mongodb"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore/mysql"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/callcenter"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/ivr"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/logger"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/probes"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/serverhttp"
	"go.uber.org/zap"
)

func main() {
	c := config.LoadConfig()
	logger := logger.New()
	logger.Debug("debug enabled")
	// Effective settings, never the credentials: enough to see at a glance that
	// the process picked up its environment and not the compiled-in defaults.
	logger.Info("starting",
		zap.String("listen", c.HTTPListenAddr),
		zap.String("templates", c.TemplatesDir),
		zap.String("datastore", c.Datastore.Mode),
		zap.Bool("mysql_dsn_set", c.MySQL.DSN != ""),
		zap.String("media_api", c.HTTPMediaAPIAddr),
	)

	err := probes.New()
	if err != nil {
		logger.Fatal("could not setup error probes", zap.Error(err))
	}

	// Initialize datastore based on configuration mode
	var ds datastore.DS

	switch strings.ToLower(c.Datastore.Mode) {
	case "mongodb":
		logger.Info("initializing MongoDB datastore")
		mongoDS, err := mongodb.New(c.MongoDB.URI, c.MongoDB.Database, logger, c.Datastore.DBPrefix, c.Datastore.BaseDomain)
		if err != nil {
			logger.Fatal("could not setup MongoDB datastore", zap.Error(err))
		}
		ds = mongoDS
		defer mongoDS.Close()

	case "mysql":
		fallthrough
	default:
		logger.Info("initializing MySQL datastore")
		mysqlDS, err := mysql.New(c.MySQL.DSN, logger)
		if err != nil {
			logger.Fatal("could not setup MySQL datastore", zap.Error(err))
		}
		ds = mysqlDS
		defer mysqlDS.Close()
	}

	callcenterConfig, err := callcenter.New(ds, logger, c.DefaultTrunk, c.HTTPExternalAPIAddr, c.HTTPMediaAPIAddr)
	if err != nil {
		logger.Fatal("could not setup callcenter configuration", zap.Error(err))
	}

	ivrConfig, err := ivr.New(ds, logger, c.DefaultTrunk, c.HTTPExternalAPIAddr, c.HTTPMediaAPIAddr)
	if err != nil {
		logger.Fatal("could not setup IVR configuration", zap.Error(err))
	}

	err = serverhttp.ListenAndServe(c.HTTPListenAddr, c.TemplatesDir, callcenterConfig, ivrConfig, logger)
	if err != nil {
		logger.Fatal("could not setup http server", zap.Error(err))
	}
}
