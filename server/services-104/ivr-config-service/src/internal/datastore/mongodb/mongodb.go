package mongodb

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

// DS represents a MongoDB datastore implementation
type DS struct {
	client     *mongo.Client
	database   *mongo.Database
	logger     *zap.Logger
	dbPrefix   string
	baseDomain string
}

// New creates a new MongoDB datastore instance
// Parameters:
//   - uri: MongoDB connection URI
//   - dbName: Default database name
//   - logger: Structured logger
//   - dbPrefix: Database prefix for multi-tenant support
//   - baseDomain: Base domain for database name construction
func New(uri string, dbName string, logger *zap.Logger, dbPrefix string, baseDomain string) (DS, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	clientOptions := options.Client().ApplyURI(uri)
	client, err := mongo.Connect(ctx, clientOptions)
	if err != nil {
		logger.Error("failed to connect to MongoDB", zap.Error(err))
		return DS{}, err
	}

	// Ping the database to verify connection
	err = client.Ping(ctx, nil)
	if err != nil {
		logger.Error("failed to ping MongoDB", zap.Error(err))
		return DS{}, err
	}

	logger.Info("successfully connected to MongoDB")

	return DS{
		client:     client,
		database:   client.Database(dbName),
		logger:     logger,
		dbPrefix:   dbPrefix,
		baseDomain: baseDomain,
	}, nil
}

// Close closes the MongoDB connection
func (d DS) Close() {
	if d.client != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		if err := d.client.Disconnect(ctx); err != nil {
			d.logger.Error("error disconnecting from MongoDB", zap.Error(err))
		} else {
			d.logger.Info("disconnected from MongoDB")
		}
	}
}

// getDatabase returns the appropriate database for a given domain
// This supports multi-tenant architecture where each domain has its own database
func (d DS) getDatabase(domain string) *mongo.Database {
	if domain == "" {
		return d.database
	}

	// Construct database name: prefix_domain (remove base domain suffix)
	dbName := d.dbPrefix + "_" + d.stripBaseDomain(domain)
	return d.client.Database(dbName)
}

// stripBaseDomain removes the base domain suffix from a domain
// Example: "company.mycountrymobile.com" -> "company"
func (d DS) stripBaseDomain(domain string) string {
	if d.baseDomain == "" {
		return domain
	}

	suffix := "." + d.baseDomain
	if len(domain) > len(suffix) && domain[len(domain)-len(suffix):] == suffix {
		return domain[:len(domain)-len(suffix)]
	}
	return domain
}
