package mongodb

import (
	"context"
	"encoding/json"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.uber.org/zap"
)

type queueDocument struct {
	UUID            primitive.ObjectID     `bson:"_id"`
	Name            string                 `bson:"name"`
	Extension       string                 `bson:"extension"`
	Domain          string                 `bson:"domain"`
	CompanyUUID     interface{}            `bson:"company_uuid"`
	RoutingStrategy string                 `bson:"routing_strategy"`
	Skills          []string               `bson:"skills"`
	Settings        map[string]interface{} `bson:"settings"`
	DeletedAt       *time.Time             `bson:"deleted_at"`
}

func (d *DS) queueLookup(queue, domain string) (datastore.QueueInfoData, error) {
	q := datastore.QueueInfoData{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	var queueDoc queueDocument
	filter := bson.M{
		"domain":     domain,
		"deleted_at": nil,
	}

	orConditions := bson.A{
		bson.M{"extension": queue},
	}

	if queueObjectID, err := primitive.ObjectIDFromHex(queue); err == nil {
		orConditions = append(orConditions, bson.M{"_id": queueObjectID})
	}

	filter["$or"] = orConditions

	err := d.database.Collection("queues").FindOne(ctx, filter).Decode(&queueDoc)

	if err != nil {
		return q, err
	}

	// Map to QueueInfoData structure
	q.Uuid = objectIDToString(queueDoc.UUID)
	q.Name = queueDoc.Name
	q.Exten = queueDoc.Extension
	q.Domain = queueDoc.Domain
	// Handle company_uuid as both ObjectID and string formats
	switch v := queueDoc.CompanyUUID.(type) {
	case primitive.ObjectID:
		q.CompanyUuid = objectIDToString(v)
	case string:
		q.CompanyUuid = v
	default:
		q.CompanyUuid = ""
	}
	if queueDoc.Settings != nil {
		if jsonBytes, err := json.Marshal(queueDoc.Settings); err != nil {
			d.logger.Error("cannot marshal queue settings", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &q.QueueSettings); err != nil {
			d.logger.Error("cannot unmarshal queue settings", zap.Error(err))
		}
	}

	// Production data may store routing_strategy/skills at the queue root instead of under settings.
	if q.QueueSettings.RoutingStrategy == "" && queueDoc.RoutingStrategy != "" {
		q.QueueSettings.RoutingStrategy = queueDoc.RoutingStrategy
	}
	if len(q.QueueSettings.Skills) == 0 && len(queueDoc.Skills) > 0 {
		q.QueueSettings.Skills = queueDoc.Skills
	}

	return q, nil
}

func (d *DS) QueueLookup(queue, domain string) (datastore.QueueInfoData, bool) {
	q, err := d.queueLookup(queue, domain)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			d.logger.Debug("queue not found", zap.String("queue", queue), zap.String("domain", domain))
			return q, false
		}
		d.logger.Error("error looking up queue", zap.Error(err))
		return q, false
	}
	return q, true
}
