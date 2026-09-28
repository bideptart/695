package mongodb

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

const ttl48HoursSeconds int32 = 48 * 60 * 60

type DS struct {
	client         *mongo.Client
	logger         *zap.Logger
	database       string
	databasePrefix string
	baseDomain     string
}

func New(uri, database, databasePrefix, baseDomain string, logger *zap.Logger) (*DS, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	clientOptions := options.Client().ApplyURI(uri)
	client, err := mongo.Connect(ctx, clientOptions)
	if err != nil {
		return nil, err
	}

	if err = client.Ping(ctx, nil); err != nil {
		return nil, err
	}

	d := &DS{
		client:         client,
		logger:         logger,
		database:       database,
		databasePrefix: databasePrefix,
		baseDomain:     baseDomain,
	}

	logger.Info("Connected to MongoDB", zap.String("database", database))

	// Create collections if they don't exist
	if err := d.CreateCollections(context.Background()); err != nil {
		logger.Warn("Failed to create collections", zap.Error(err))
	}

	// Initialize indexes
	if err := d.InitIndexes(context.Background()); err != nil {
		logger.Warn("Failed to create indexes", zap.Error(err))
	}

	return d, nil
}

func (d *DS) CreateCollections(ctx context.Context) error {
	db := d.client.Database(d.database)

	// List of collections to create
	collectionsToCreate := []string{
		"live_calls",
		"agents",
		"queues",
		"members",
	}

	// Get existing collections
	existingCollections, err := db.ListCollectionNames(ctx, bson.M{})
	if err != nil {
		d.logger.Error("Failed to list existing collections", zap.Error(err))
		return err
	}

	// Check which collections need to be created
	existingMap := make(map[string]bool)
	for _, name := range existingCollections {
		existingMap[name] = true
	}

	// Create missing collections
	for _, collName := range collectionsToCreate {
		if !existingMap[collName] {
			d.logger.Info("Creating collection", zap.String("collection", collName))
			err := db.CreateCollection(ctx, collName)
			if err != nil {
				d.logger.Warn("Failed to create collection (may already exist)", zap.String("collection", collName), zap.Error(err))
				// Continue anyway - collection might have been created concurrently
			} else {
				d.logger.Info("Successfully created collection", zap.String("collection", collName))
			}
		} else {
			d.logger.Info("Collection already exists", zap.String("collection", collName))
		}
	}

	return nil
}

func (d *DS) InitIndexes(ctx context.Context) error {
	db := d.client.Database(d.database)

	// live_calls collection indexes
	liveCalls := db.Collection("live_calls")
	liveCallsIndexModels := []mongo.IndexModel{
		{
			Keys:    bson.M{"call_uuid": 1},
			Options: options.Index().SetUnique(true),
		},
		{
			Keys: bson.M{"queue_uuid": 1},
		},
		{
			Keys: bson.M{"status": 1},
		},
		{
			Keys: bson.M{"started_at": -1},
		},
		{
			Keys: bson.M{"answered_at": 1},
		},
		{
			Keys: bson.M{"bridged_at": 1},
		},
		{
			Keys:    bson.M{"ended_at": 1},
			Options: options.Index().SetExpireAfterSeconds(2592000), // 30 days TTL
		},
		{
			Keys:    bson.M{"created_at": 1},
			Options: options.Index().SetName("ttl_live_calls_created_at_48h").SetExpireAfterSeconds(ttl48HoursSeconds),
		},
	}

	_, err := liveCalls.Indexes().CreateMany(ctx, liveCallsIndexModels)
	if err != nil {
		d.logger.Error("Failed to create live_calls indexes", zap.Error(err))
		// Don't return - continue with other indexes
	} else {
		d.logger.Info("Successfully created live_calls indexes")
	}

	agents := db.Collection("agents")
	agentIndexModels := []mongo.IndexModel{
		{
			Keys: bson.D{{Key: "name", Value: 1}},
		},
		{
			Keys: bson.D{{Key: "queue_uuid", Value: 1}, {Key: "status", Value: 1}, {Key: "state", Value: 1}},
		},
		{
			Keys: bson.D{{Key: "queue_uuid", Value: 1}, {Key: "user_detail.skills", Value: 1}, {Key: "status", Value: 1}, {Key: "state", Value: 1}},
		},
	}

	_, err = agents.Indexes().CreateMany(ctx, agentIndexModels)
	if err != nil {
		d.logger.Error("Failed to create agents indexes", zap.Error(err))
	} else {
		d.logger.Info("Successfully created agents indexes")
	}

	members := db.Collection("members")
	memberIndexModels := []mongo.IndexModel{
		{
			Keys:    bson.M{"created_at": 1},
			Options: options.Index().SetName("ttl_members_created_at_48h").SetExpireAfterSeconds(ttl48HoursSeconds),
		},
	}

	_, err = members.Indexes().CreateMany(ctx, memberIndexModels)
	if err != nil {
		d.logger.Error("Failed to create members indexes", zap.Error(err))
	} else {
		d.logger.Info("Successfully created members indexes")
	}

	d.logger.Info("Successfully created all indexes")
	return nil
}

func (d *DS) Close() error {
	if d.client != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return d.client.Disconnect(ctx)
	}
	return nil
}

func (d *DS) GetClient() *mongo.Client {
	return d.client
}

func (d *DS) GetDatabase() *mongo.Database {
	return d.client.Database(d.database)
}
