package mongodb

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

type DS struct {
	client   *mongo.Client
	db       *mongo.Database
	logger   *zap.Logger
	ctx      context.Context
	cancelFn context.CancelFunc
}

func New(uri string, database string, logger *zap.Logger) (*DS, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	clientOptions := options.Client().ApplyURI(uri)
	client, err := mongo.Connect(ctx, clientOptions)
	if err != nil {
		return nil, err
	}

	// Ping the database to verify connection
	err = client.Ping(ctx, nil)
	if err != nil {
		return nil, err
	}

	appCtx, appCancel := context.WithCancel(context.Background())

	d := &DS{
		client:   client,
		db:       client.Database(database),
		logger:   logger,
		ctx:      appCtx,
		cancelFn: appCancel,
	}

	logger.Info("connected to MongoDB", zap.String("database", database))
	return d, nil
}

func (d *DS) Close() {
	d.cancelFn()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := d.client.Disconnect(ctx); err != nil {
		d.logger.Error("error disconnecting from MongoDB", zap.Error(err))
	}
}
