package mongodb

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

const DefaultCallTimeout = 45

type DS struct {
	client         *mongo.Client
	db             *mongo.Database
	databasePrefix string
	baseDomain     string
	logger         *zap.Logger
	ctx            context.Context
	cancel         context.CancelFunc
}

func New(uri, database string, databasePrefix string, baseDomain string, logger *zap.Logger) (*DS, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)

	clientOptions := options.Client().ApplyURI(uri)
	client, err := mongo.Connect(ctx, clientOptions)
	if err != nil {
		cancel()
		return nil, err
	}

	// Ping the database to verify connection
	if err = client.Ping(ctx, nil); err != nil {
		cancel()
		return nil, err
	}

	d := &DS{
		client:         client,
		databasePrefix: databasePrefix,
		baseDomain:     baseDomain,
		db:             client.Database(database),
		logger:         logger,
		ctx:            context.Background(),
		cancel:         cancel,
	}

	logger.Info("Connected to MongoDB", zap.String("database", database))
	return d, nil
}

func (d *DS) Close() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := d.client.Disconnect(ctx); err != nil {
		d.logger.Error("error disconnecting from MongoDB", zap.Error(err))
	}
}
