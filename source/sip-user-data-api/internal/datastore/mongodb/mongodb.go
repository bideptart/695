package mongodb

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

type DS struct {
	client               *mongo.Client
	tenantDatabasePrefix string
	baseDomain           string
	database             *mongo.Database
	logger               *zap.Logger
}

func New(uri string, tenantDatabasePrefix string, baseDomain string, databaseName string, logger *zap.Logger) (*DS, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	client, err := mongo.Connect(ctx, options.Client().ApplyURI(uri))
	if err != nil {
		return nil, err
	}

	// Ping the database to verify connection
	if err := client.Ping(ctx, nil); err != nil {
		return nil, err
	}

	d := &DS{
		client:               client,
		tenantDatabasePrefix: tenantDatabasePrefix,
		baseDomain:           baseDomain,
		database:             client.Database(databaseName),
		logger:               logger,
	}

	return d, nil
}

func (d *DS) Close() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := d.client.Disconnect(ctx); err != nil {
		d.logger.Error("error closing mongodb connection", zap.Error(err))
	}
}
