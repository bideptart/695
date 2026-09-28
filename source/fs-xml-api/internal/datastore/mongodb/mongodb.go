package mongodb

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

type DS struct {
	client         *mongo.Client
	database       *mongo.Database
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
		database:       client.Database(database),
		logger:         logger,
		ctx:            context.Background(),
		cancel:         cancel,
	}

	logger.Info("Connected to MongoDB", zap.String("database", database))
	return d, nil
}

func (d *DS) Close() {
	if d.cancel != nil {
		d.cancel()
	}
	if d.client != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		d.client.Disconnect(ctx)
	}
}

// Helper function to convert BSON map to struct
func mapToStruct(m map[string]interface{}, v interface{}) error {
	bsonBytes, err := bson.Marshal(m)
	if err != nil {
		return err
	}
	return bson.Unmarshal(bsonBytes, v)
}

// Helper function to convert ObjectID to string, returns empty string if ObjectID is zero
func objectIDToString(oid primitive.ObjectID) string {
	if oid.IsZero() {
		return ""
	}
	return oid.Hex()
}
