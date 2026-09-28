package main

import (
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/callcenter"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/config"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/datastore/mongodb"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/logger"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/nats"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/probes"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/serverhttp"

	"go.uber.org/zap"
)

func main() {
	c := config.LoadConfig()
	log := logger.New()
	log.Debug("debug enabled")

	// Setup error probes
	err := probes.New()
	if err != nil {
		log.Fatal("could not setup error probes", zap.Error(err))
	}

	// Connect to MongoDB
	log.Info("Using MongoDB datastore")
	mongoDB, err := mongodb.New(c.MongoDB.URI, c.MongoDB.Database, c.DatabasePrefix, c.BaseDomain, log)
	if err != nil {
		log.Fatal("could not setup mongodb", zap.Error(err))
	}
	defer mongoDB.Close()

	// Setup NATS connection
	natsConn, err := nats.New(c.NATS.URL, log)
	if err != nil {
		log.Fatal("could not setup nats", zap.Error(err))
	}
	defer natsConn.Close()

	cc, err := callcenter.New(
		mongoDB,
		natsConn,
		log,
		callcenter.ContactActivityConfig{
			Enabled:           c.ContactActivity.Enabled,
			HTTPExternalAddr:  c.ContactActivity.HTTPExternalAddr,
			PrivateCallSecret: c.PrivateCallSecret,
		},
	)
	if err != nil {
		log.Fatal("could not setup callcenter", zap.Error(err))
	}

	// Start NATS subscribers
	err = cc.SubscribeToEvents()
	if err != nil {
		log.Fatal("could not subscribe to events", zap.Error(err))
	}

	cc.StartHangupRecoveryLoop()

	// Start HTTP server
	err = serverhttp.ListenAndServe(c.HTTPListenAddr, []byte(c.JWTSecretKey), mongoDB, cc, log)
	if err != nil {
		log.Fatal("could not setup http server", zap.Error(err))
	}
}
